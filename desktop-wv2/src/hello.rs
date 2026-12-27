use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use windows::core::{factory, HSTRING};
use windows::Security::Credentials::UI::{
    UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::System::WinRT::{
    IUserConsentVerifierInterop, RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
};
use windows_future::IAsyncOperation;

static CHECKING_HELLO: AtomicBool = AtomicBool::new(false);

#[link(name = "ntdll")]
extern "system" {
    fn RtlGetVersion(version_info: *mut OSVERSIONINFOW) -> i32;
}

fn windows_build_number() -> u32 {
    unsafe {
        let mut info = OSVERSIONINFOW {
            dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
            ..Default::default()
        };
        if RtlGetVersion(&mut info) == 0 {
            info.dwBuildNumber
        } else {
            0
        }
    }
}

fn is_window_focused(hwnd_raw: isize) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        GetForegroundWindow() == hwnd && !IsIconic(hwnd).as_bool()
    }
}

fn is_window_valid_and_not_minimized(hwnd_raw: isize) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        IsWindow(Some(hwnd)).as_bool() && !IsIconic(hwnd).as_bool()
    }
}

fn run_hello_native(hwnd_raw: isize) -> i32 {
    unsafe {
        let hr = RoInitialize(RO_INIT_MULTITHREADED);
        let initialized = hr.is_ok();
        let res = (|| -> windows::core::Result<i32> {
            let available = UserConsentVerifier::CheckAvailabilityAsync()?.join()?;
            if available != UserConsentVerifierAvailability::Available {
                return Ok(available.0);
            }
            let verifier: IUserConsentVerifierInterop = factory::<
                UserConsentVerifier,
                IUserConsentVerifierInterop,
            >()?;
            if hwnd_raw == 0 {
                return Ok(10);
            }
            let hwnd = HWND(hwnd_raw as *mut _);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != GetCurrentProcessId() || !IsWindowVisible(hwnd).as_bool() {
                return Ok(-1);
            }
            let message = HSTRING::from("想要写作 · 请验证当前用户以访问书库或管理同步账号");
            let op: IAsyncOperation<UserConsentVerificationResult> =
                verifier.RequestVerificationForWindowAsync(hwnd, &message)?;
            let result = op.join()?;
            Ok(result.0)
        })();
        if initialized {
            RoUninitialize();
        }
        res.unwrap_or(-1)
    }
}

pub fn check_hello(verify: bool, hwnd_raw: isize, lock_epoch: &AtomicU64) -> i32 {
    if CHECKING_HELLO
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return 4;
    }

    struct ResetGuard;
    impl Drop for ResetGuard {
        fn drop(&mut self) {
            CHECKING_HELLO.store(false, Ordering::SeqCst);
        }
    }
    let _guard = ResetGuard;

    if windows_build_number() < 22000 {
        return -2;
    }
    if verify && !is_window_focused(hwnd_raw) {
        return 6;
    }

    let epoch = lock_epoch.load(Ordering::SeqCst);
    let target_hwnd = if verify { hwnd_raw } else { 0 };
    let result = run_hello_native(target_hwnd);

    if epoch != lock_epoch.load(Ordering::SeqCst) || !is_window_valid_and_not_minimized(hwnd_raw) {
        return 6;
    }
    result
}
