use serde::Serialize;
use std::collections::HashMap;
use std::env;
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, NO_ERROR};
use windows::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER,
    GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

const SYNC_PORT: u16 = 47231;
const MAX_WIRE: usize = 176 * 1024 * 1024;
const MAX_SOCKETS: usize = 4;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Serialize)]
pub struct HostResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub type ExchangeDispatcher = Arc<dyn Fn(String, String) + Send + Sync>;

struct ActiveServer {
    ip: String,
    salt: String,
    stop: Arc<AtomicBool>,
}

pub struct SyncManager {
    generation: AtomicU64,
    active: Mutex<Option<ActiveServer>>,
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<Option<String>>>>>,
    dispatcher: ExchangeDispatcher,
}

impl SyncManager {
    pub fn new(dispatcher: ExchangeDispatcher) -> Self {
        Self {
            generation: AtomicU64::new(0),
            active: Mutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            dispatcher,
        }
    }

    pub fn stop(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Some(srv) = self.active.lock().unwrap().take() {
            srv.stop.store(true, Ordering::SeqCst);
        }
        let mut map = self.pending.lock().unwrap();
        for (_, tx) in map.drain() {
            let _ = tx.send(None);
        }
    }

    pub fn resolve_return(&self, nonce: &str, result: Option<String>) {
        if let Some(tx) = self.pending.lock().unwrap().remove(nonce) {
            let _ = tx.send(result);
        }
    }

    pub fn host(&self, salt_opt: Option<String>, mode: Option<String>) -> HostResponse {
        let Some(salt) = salt_opt else {
            self.stop();
            return HostResponse {
                ip: None,
                error: None,
            };
        };

        if salt.len() != 32 || !salt.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
            return HostResponse {
                ip: None,
                error: Some("salt".to_string()),
            };
        }

        let mode_str = mode.unwrap_or_else(|| "lan".to_string());
        let current_gen = self.generation.fetch_add(1, Ordering::SeqCst) + 1;

        let net = match detect_network(&mode_str) {
            Ok(n) => n,
            Err(_) => {
                if self.generation.load(Ordering::SeqCst) == current_gen {
                    self.stop();
                }
                let msg = if mode_str == "lan" {
                    "未找到可用的局域网地址"
                } else {
                    "请先连接 Tailscale"
                };
                return HostResponse {
                    ip: None,
                    error: Some(msg.to_string()),
                };
            }
        };

        if self.generation.load(Ordering::SeqCst) != current_gen {
            return HostResponse {
                ip: None,
                error: None,
            };
        }

        {
            let guard = self.active.lock().unwrap();
            if let Some(srv) = guard.as_ref() {
                if srv.ip == net.ip && srv.salt == salt && !srv.stop.load(Ordering::SeqCst) {
                    return HostResponse {
                        ip: Some(net.ip),
                        error: None,
                    };
                }
            }
        }

        if let Some(old) = self.active.lock().unwrap().take() {
            old.stop.store(true, Ordering::SeqCst);
            thread::sleep(Duration::from_millis(60));
        }

        let bind_addr: SocketAddr = match format!("{}:{SYNC_PORT}", net.ip).parse() {
            Ok(a) => a,
            Err(_) => {
                return HostResponse {
                    ip: None,
                    error: Some("未找到可用的局域网地址".to_string()),
                };
            }
        };

        let listener = match TcpListener::bind(bind_addr) {
            Ok(l) => l,
            Err(e) => {
                if self.generation.load(Ordering::SeqCst) == current_gen {
                    self.stop();
                }
                let msg = if e.kind() == ErrorKind::AddrInUse {
                    "同步端口已占用"
                } else if mode_str == "lan" {
                    "未找到可用的局域网地址"
                } else {
                    "请先连接 Tailscale"
                };
                return HostResponse {
                    ip: None,
                    error: Some(msg.to_string()),
                };
            }
        };

        if listener.set_nonblocking(true).is_err() {
            return HostResponse {
                ip: None,
                error: Some("同步监听初始化失败".to_string()),
            };
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        if self.generation.load(Ordering::SeqCst) != current_gen {
            return HostResponse {
                ip: None,
                error: None,
            };
        }

        *self.active.lock().unwrap() = Some(ActiveServer {
            ip: net.ip.clone(),
            salt: salt.clone(),
            stop: stop_flag.clone(),
        });

        let pending = self.pending.clone();
        let dispatcher = self.dispatcher.clone();
        let expected_ip = net.ip.clone();
        let mode_owned = mode_str.clone();
        if mode_str=="lan" {
            let quit=stop_flag.clone();
            let local=net.ip.clone();
            thread::spawn(move || discover(local,quit));
        }

        thread::spawn(move || {
            let active_conns = Arc::new(AtomicUsize::new(0));
            while !stop_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, peer_addr)) => {
                        if active_conns.load(Ordering::SeqCst) >= MAX_SOCKETS {
                            drop(stream);
                            continue;
                        }
                        active_conns.fetch_add(1, Ordering::SeqCst);
                        let conns = active_conns.clone();
                        let salt_c = salt.clone();
                        let mode_c = mode_owned.clone();
                        let expected_ip_c = expected_ip.clone();
                        let pending_c = pending.clone();
                        let dispatcher_c = dispatcher.clone();
                        let stop_c = stop_flag.clone();

                        thread::spawn(move || {
                            struct ConnGuard(Arc<AtomicUsize>);
                            impl Drop for ConnGuard {
                                fn drop(&mut self) {
                                    self.0.fetch_sub(1, Ordering::SeqCst);
                                }
                            }
                            let _guard = ConnGuard(conns);
                            handle_connection(
                                stream,
                                peer_addr,
                                &mode_c,
                                &expected_ip_c,
                                &salt_c,
                                pending_c,
                                dispatcher_c,
                                stop_c,
                            );
                        });
                    }
                    Err(e) if e.kind() == ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(40));
                    }
                    Err(_) => {
                        thread::sleep(Duration::from_millis(80));
                    }
                }
            }
        });

        HostResponse {
            ip: Some(net.ip),
            error: None,
        }
    }
}

fn random_hex_32() -> Option<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).ok()?;
    let mut out = String::with_capacity(64);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    Ok::<_, ()>(out).ok()
}

fn is_valid_box_wire(s: &str) -> bool {
    let rest = if s.len() > 33 && s.as_bytes()[32] == b':' {
        let prefix = &s[..32];
        if !prefix
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        {
            return false;
        }
        &s[33..]
    } else {
        s
    };

    let Some((iv, cipher)) = rest.split_once('.') else {
        return false;
    };
    if iv.len() != 16 || cipher.is_empty() {
        return false;
    }
    iv.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'+' || b == b'/')
        && cipher
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
}

#[allow(clippy::too_many_arguments)]
fn handle_connection(
    mut stream: TcpStream,
    peer_addr: SocketAddr,
    mode: &str,
    expected_ip: &str,
    salt: &str,
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<Option<String>>>>>,
    dispatcher: ExchangeDispatcher,
    stop: Arc<AtomicBool>,
) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(35)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(35)));

    let peer_ip = match peer_addr {
        SocketAddr::V4(v4) => v4.ip().to_string(),
        SocketAddr::V6(v6) => match v6.ip().to_ipv4_mapped() {
            Some(v4) => v4.to_string(),
            None => return,
        },
    };

    let Ok(now) = detect_network(mode) else {
        return;
    };
    if now.ip != expected_ip || !now.allows(&peer_ip) || stop.load(Ordering::SeqCst) {
        return;
    }

    let Some(rand_part) = random_hex_32() else {
        return;
    };
    let nonce = format!("{salt}{rand_part}");

    if stream.write_all(format!("{nonce}\n").as_bytes()).is_err() {
        return;
    }
    let _ = stream.flush();

    let mut raw = Vec::new();
    let mut buf = [0u8; 8192];
    let deadline = Instant::now() + Duration::from_secs(35);
    loop {
        if stop.load(Ordering::SeqCst) || Instant::now() > deadline {
            return;
        }
        match stream.read(&mut buf) {
            Ok(0) => return,
            Ok(n) => {
                if raw.len() + n > MAX_WIRE {
                    return;
                }
                if let Some(pos) = buf[..n].iter().position(|&b| b == b'\n') {
                    raw.extend_from_slice(&buf[..pos]);
                    break;
                }
                raw.extend_from_slice(&buf[..n]);
            }
            Err(_) => return,
        }
    }

    let Ok(box_str) = std::str::from_utf8(&raw) else {
        return;
    };
    let trimmed = box_str.trim_end_matches('\r');
    if !is_valid_box_wire(trimmed) {
        return;
    }

    let (tx, rx) = mpsc::channel();
    pending.lock().unwrap().insert(nonce.clone(), tx);
    dispatcher(nonce.clone(), trimmed.to_string());

    let response = match rx.recv_timeout(Duration::from_secs(30)) {
        Ok(Some(resp)) if !resp.is_empty() && resp.len() <= MAX_WIRE => Some(resp),
        _ => None,
    };
    pending.lock().unwrap().remove(&nonce);

    if let Some(resp) = response {
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.write_all(b"\n");
        let _ = stream.flush();
    }
}

struct NetworkInfo {
    ip: String,
    lan_mask: Option<u32>,
    tailscale_peers: Option<Vec<String>>,
}

// Respond to a fixed, content-free ping only on the selected private subnet.
// Discovery does not grant access. Pairing still requires account authentication.
fn discover(local:String,stop:Arc<AtomicBool>){
    let Ok(socket)=std::net::UdpSocket::bind(("0.0.0.0",47232)) else{return};
    if socket.set_read_timeout(Some(Duration::from_millis(450))).is_err(){return}
    let mut buf=[0;64];
    while !stop.load(Ordering::SeqCst){
        if let Ok((n,peer))=socket.recv_from(&mut buf){
            if &buf[..n]!=b"IWRITE_DISCOVER_V1"||stop.load(Ordering::SeqCst){continue}
            if let Ok(net)=detect_network("lan"){
                if net.ip==local&&net.allows(&peer.ip().to_string()){
                    let _=socket.send_to(b"IWRITE_HOST_V1",peer);
                }
            }
            thread::sleep(Duration::from_millis(80));
        }
    }
}

impl NetworkInfo {
    fn allows(&self, peer: &str) -> bool {
        if let Some(mask) = self.lan_mask {
            return same_subnet(&self.ip, mask, peer);
        }
        if let Some(peers) = &self.tailscale_peers {
            return peers.iter().any(|p| p == peer);
        }
        false
    }
}

fn is_lan_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

fn is_tailscale_ipv4(ip_str: &str) -> bool {
    if ip_str == "100.100.100.100" {
        return false;
    }
    let Ok(ip) = ip_str.parse::<Ipv4Addr>() else {
        return false;
    };
    if ip.to_string() != ip_str {
        return false;
    }
    let [a, b, _, _] = ip.octets();
    a == 100 && (64..=127).contains(&b)
}

fn same_subnet(local_str: &str, mask: u32, peer_str: &str) -> bool {
    let Ok(local) = local_str.parse::<Ipv4Addr>() else {
        return false;
    };
    let Ok(peer) = peer_str.parse::<Ipv4Addr>() else {
        return false;
    };
    if !is_lan_ipv4(peer) || peer == local {
        return false;
    }
    (u32::from(local) & mask) == (u32::from(peer) & mask)
}

struct AdapterIpv4 {
    friendly_name: String,
    description: String,
    ip: Ipv4Addr,
    mask: u32,
}

fn list_active_ipv4_adapters() -> Vec<AdapterIpv4> {
    let mut out = Vec::new();
    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut buf_len = 16384u32;
    let mut buffer = vec![0u8; buf_len as usize];

    unsafe {
        let mut status = GetAdaptersAddresses(
            AF_INET.0 as u32,
            flags,
            None,
            Some(buffer.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
            &mut buf_len,
        );
        if status == ERROR_BUFFER_OVERFLOW.0 {
            buffer.resize(buf_len as usize, 0);
            status = GetAdaptersAddresses(
                AF_INET.0 as u32,
                flags,
                None,
                Some(buffer.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
                &mut buf_len,
            );
        }
        if status != NO_ERROR.0 {
            return out;
        }

        let mut curr = buffer.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
        while !curr.is_null() {
            let adapter = &*curr;
            if adapter.OperStatus == IfOperStatusUp {
                let friendly_name = adapter.FriendlyName.to_string().unwrap_or_default();
                let description = adapter.Description.to_string().unwrap_or_default();
                let mut unicast = adapter.FirstUnicastAddress;
                while !unicast.is_null() {
                    let ua = &*unicast;
                    if !ua.Address.lpSockaddr.is_null() {
                        let sa = &*(ua.Address.lpSockaddr as *const SOCKADDR_IN);
                        if sa.sin_family == AF_INET {
                            let ip = Ipv4Addr::from(u32::from_be(sa.sin_addr.S_un.S_addr));
                            let prefix = ua.OnLinkPrefixLength;
                            let mask = if prefix == 0 {
                                0
                            } else if prefix >= 32 {
                                u32::MAX
                            } else {
                                u32::MAX << (32 - prefix)
                            };
                            if !ip.is_loopback() && mask != 0 {
                                out.push(AdapterIpv4 {
                                    friendly_name: friendly_name.clone(),
                                    description: description.clone(),
                                    ip,
                                    mask,
                                });
                            }
                        }
                    }
                    unicast = ua.Next;
                }
            }
            curr = adapter.Next;
        }
    }
    out
}

fn is_excluded_lan_adapter(name: &str, desc: &str) -> bool {
    let combined = format!("{name} {desc}").to_lowercase();
    [
        "tailscale",
        "loopback",
        "vmware",
        "virtualbox",
        "vethernet",
        "wintun",
        "vpn",
    ]
    .iter()
    .any(|kw| combined.contains(kw))
}

fn detect_network(mode: &str) -> Result<NetworkInfo, String> {
    let adapters = list_active_ipv4_adapters();

    if mode == "lan" {
        for a in adapters {
            if !is_excluded_lan_adapter(&a.friendly_name, &a.description) && is_lan_ipv4(a.ip) {
                return Ok(NetworkInfo {
                    ip: a.ip.to_string(),
                    lan_mask: Some(a.mask),
                    tailscale_peers: None,
                });
            }
        }
        return Err("no LAN".to_string());
    }

    let pf = env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let exe = PathBuf::from(pf).join("Tailscale").join("tailscale.exe");
    let output = Command::new(exe)
        .args(["status", "--json"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|_| "offline".to_string())?;
    if !output.status.success() {
        return Err("offline".to_string());
    }
    let state: serde_json::Value =
        serde_json::from_slice(&output.stdout).map_err(|_| "offline".to_string())?;
    if state.get("BackendState").and_then(|v| v.as_str()) != Some("Running") {
        return Err("offline".to_string());
    }
    let ip = state
        .get("TailscaleIPs")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .find(|s| is_tailscale_ipv4(s))
        })
        .ok_or_else(|| "offline".to_string())?
        .to_string();

    let has_ts_iface = adapters.iter().any(|a| {
        (a.friendly_name.to_lowercase().contains("tailscale")
            || a.description.to_lowercase().contains("tailscale"))
            && a.ip.to_string() == ip
    });
    if !has_ts_iface {
        return Err("offline".to_string());
    }

    let mut peers = Vec::new();
    if let Some(peer_map) = state.get("Peer").and_then(|v| v.as_object()) {
        for peer in peer_map.values() {
            if let Some(ips) = peer.get("TailscaleIPs").and_then(|v| v.as_array()) {
                for p_ip in ips.iter().filter_map(|v| v.as_str()) {
                    if is_tailscale_ipv4(p_ip) {
                        peers.push(p_ip.to_string());
                    }
                }
            }
        }
    }

    Ok(NetworkInfo {
        ip,
        lan_mask: None,
        tailscale_peers: Some(peers),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_lan_subnet_and_tailscale_ips() {
        assert!(is_lan_ipv4(Ipv4Addr::new(192, 168, 1, 10)));
        assert!(is_lan_ipv4(Ipv4Addr::new(10, 0, 0, 5)));
        assert!(is_lan_ipv4(Ipv4Addr::new(172, 16, 0, 1)));
        assert!(!is_lan_ipv4(Ipv4Addr::new(8, 8, 8, 8)));

        let mask24 = u32::MAX << 8;
        assert!(same_subnet("192.168.1.10", mask24, "192.168.1.25"));
        assert!(!same_subnet("192.168.1.10", mask24, "192.168.1.10"));
        assert!(!same_subnet("192.168.1.10", mask24, "192.168.2.25"));

        assert!(is_tailscale_ipv4("100.64.0.1"));
        assert!(is_tailscale_ipv4("100.127.255.254"));
        assert!(!is_tailscale_ipv4("100.100.100.100"));
        assert!(!is_tailscale_ipv4("100.63.0.1"));
    }

    #[test]
    fn validates_wire_box_format() {
        assert!(is_valid_box_wire("AAAAAAAAAAAAAAAA.BBBBBBBBBBBB=="));
        assert!(is_valid_box_wire("0123456789abcdef0123456789abcdef:AAAAAAAAAAAAAAAA.BBBB=="));
        assert!(!is_valid_box_wire("short.BBBB=="));
        assert!(!is_valid_box_wire("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz:AAAAAAAAAAAAAAAA.BBBB=="));
        assert!(!is_valid_box_wire("no-dot-payload"));
    }
}
