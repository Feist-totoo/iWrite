#define NOMINMAX
#include <windows.h>
#include <node_api.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Security.Credentials.UI.h>
#include <UserConsentVerifierInterop.h>
#include <memory>
using namespace winrt;
using namespace Windows::Security::Credentials::UI;

// Resolve Node-API from the running Electron executable, including renamed builds.
#define FUNCTIONS(X) X(get_cb_info) X(get_value_bigint_uint64) X(create_promise) X(create_async_work) X(queue_async_work) X(delete_async_work) X(create_string_utf8) X(create_int32) X(resolve_deferred) X(create_function) X(set_named_property)
#define DECLARE(name) static decltype(&napi_##name) api_##name;
FUNCTIONS(DECLARE)

struct Task {
    HWND hwnd{};
    int result=-1;
    napi_deferred deferred{};
    napi_async_work work{};
};
void execute(napi_env,void* ptr){
    Task& task=*static_cast<Task*>(ptr);
    try{
        init_apartment(apartment_type::multi_threaded);
        struct Cleanup{~Cleanup(){uninit_apartment();}} cleanup;
        auto available=UserConsentVerifier::CheckAvailabilityAsync().get();
        if(available!=UserConsentVerifierAvailability::Available){
            task.result=static_cast<int>(available);return;
        }
        auto verifier=get_activation_factory<UserConsentVerifier,IUserConsentVerifierInterop>();
        if(!task.hwnd){task.result=10;return;} // availability check only
        DWORD pid=0;
        GetWindowThreadProcessId(task.hwnd,&pid);
        if(pid!=GetCurrentProcessId()||!IsWindowVisible(task.hwnd))return;
        Windows::Foundation::IAsyncOperation<UserConsentVerificationResult> operation{nullptr};
        hstring message=L"想要写作 · 验证后可管理本机书库的同步账号";
        check_hresult(verifier->RequestVerificationForWindowAsync(task.hwnd,
            reinterpret_cast<HSTRING>(get_abi(message)),guid_of<decltype(operation)>(),put_abi(operation)));
        auto result=operation.get();
        task.result=static_cast<int>(result);
    }catch(...){task.result=-1;}
}
void complete(napi_env env,napi_status status,void* ptr){
    std::unique_ptr<Task> task(static_cast<Task*>(ptr));
    napi_value result;
    api_create_int32(env,status==napi_ok?task->result:-1,&result);
    api_resolve_deferred(env,task->deferred,result);
    api_delete_async_work(env,task->work);
}
napi_value check(napi_env env,napi_callback_info info){
    size_t argc=1;
    napi_value arg,promise,name;
    uint64_t handle=0;bool exact=false;
    if(api_get_cb_info(env,info,&argc,&arg,nullptr,nullptr)!=napi_ok||argc!=1||
       api_get_value_bigint_uint64(env,arg,&handle,&exact)!=napi_ok||!exact)return nullptr;
    auto task=std::make_unique<Task>();
    task->hwnd=reinterpret_cast<HWND>(handle);
    if(api_create_promise(env,&task->deferred,&promise)!=napi_ok||
       api_create_string_utf8(env,"WindowsHello",NAPI_AUTO_LENGTH,&name)!=napi_ok||
       api_create_async_work(env,nullptr,name,execute,complete,task.get(),&task->work)!=napi_ok)return nullptr;
    if(api_queue_async_work(env,task->work)!=napi_ok){api_delete_async_work(env,task->work);return nullptr;}
    task.release();
    return promise;
}
NAPI_MODULE_INIT(){
#define LOAD(name) api_##name=reinterpret_cast<decltype(api_##name)>(GetProcAddress(GetModuleHandleW(nullptr),"napi_" #name)); if(!api_##name)return nullptr;
    FUNCTIONS(LOAD)
    napi_value fn;
    api_create_function(env,"check",NAPI_AUTO_LENGTH,check,nullptr,&fn);
    api_set_named_property(env,exports,"check",fn);
    return exports;
}