param(
    [ValidateSet('Status', 'Store', 'Run', 'RunCompactV4', 'SetupAndRun', 'OfflineCheck')]
    [string]$Action = 'Status'
)
$ErrorActionPreference = 'Stop'

# No key is embedded in source, arguments, history, or a project file.
if (-not ('NauryzLocalCredential' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security;
public static class NauryzLocalCredential {
    private const string Target = "NauryzAI/Anthropic/LocalTests";
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential {
        public uint Flags, Type;
        public string TargetName, Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist, AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias, UserName;
    }
    [DllImport("advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool Read(string target, uint type, uint flags, out IntPtr credential);
    [DllImport("advapi32.dll", EntryPoint="CredWriteW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool Write(ref Credential credential, uint flags);
    [DllImport("advapi32.dll")] private static extern void CredFree(IntPtr buffer);
    public static bool Exists() {
        IntPtr pointer;
        if (Read(Target, 1, 0, out pointer)) { CredFree(pointer); return true; }
        int code = Marshal.GetLastWin32Error();
        if (code == 1168) return false;
        throw new InvalidOperationException("Credential Manager unavailable; error code " + code);
    }
    public static void Store(SecureString secret) {
        if (Exists()) throw new InvalidOperationException("Named credential already exists; automatic overwrite is disabled.");
        if (secret == null || secret.Length == 0 || secret.Length > 1280)
            throw new InvalidOperationException("Empty or oversized credential; nothing saved.");
        IntPtr blob = Marshal.SecureStringToCoTaskMemUnicode(secret);
        try {
            Credential credential = new Credential {
                Type = 1, TargetName = Target, UserName = "NauryzAI-local-tests",
                Comment = "Anthropic key for explicitly approved local Nauryz tests",
                CredentialBlob = blob, CredentialBlobSize = (uint)(secret.Length * 2),
                Persist = 2
            };
            if (!Write(ref credential, 0)) throw new InvalidOperationException("Credential save failed; error code " + Marshal.GetLastWin32Error());
        } finally { Marshal.ZeroFreeCoTaskMemUnicode(blob); }
    }
    public static void LoadIntoProcess() {
        IntPtr pointer;
        if (!Read(Target, 1, 0, out pointer)) throw new InvalidOperationException("Named credential unavailable; error code " + Marshal.GetLastWin32Error());
        try {
            Credential credential = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
            if (credential.CredentialBlobSize == 0 || credential.CredentialBlobSize % 2 != 0)
                throw new InvalidOperationException("Invalid credential encoding.");
            Environment.SetEnvironmentVariable("ANTHROPIC_API_KEY", Marshal.PtrToStringUni(credential.CredentialBlob, (int)credential.CredentialBlobSize / 2), EnvironmentVariableTarget.Process);
        } finally { CredFree(pointer); }
    }
    public static void ClearProcess() {
        Environment.SetEnvironmentVariable("ANTHROPIC_API_KEY", null, EnvironmentVariableTarget.Process);
    }
}
'@
}

function Invoke-NauryzApprovedTest {
    param([ValidateSet('HealthV3', 'CompactV4')][string]$Test = 'HealthV3')
    $lockName = 'nauryz-ai-two-text-health-v3.lock'
    $scriptName = 'run-health-v3-test.mjs'
    if ($Test -eq 'CompactV4') {
        $lockName = 'nauryz-ai-two-text-compact-v4.lock'
        $scriptName = 'run-compact-v4-test.mjs'
    }
    $lock = Join-Path ([System.IO.Path]::GetTempPath()) $lockName
    if (Test-Path -LiteralPath $lock) { throw 'Approved test lock already consumed. No credential loaded or request sent.' }
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    try {
        [NauryzLocalCredential]::LoadIntoProcess()
        Remove-Item Env:OPENAI_API_KEY, Env:SUPABASE_URL, Env:SUPABASE_ANON_KEY -ErrorAction SilentlyContinue
        if ($Test -eq 'CompactV4') { $env:NAURYZ_COMPACT_V4_EXECUTE = '1' }
        else { $env:NAURYZ_HEALTH_V3_EXECUTE = '1' }
        & $node (Join-Path $PSScriptRoot $scriptName)
        if ($LASTEXITCODE -ne 0) { throw 'Test failed or stopped. Do not retry automatically; lock remains consumed.' }
    } finally {
        [NauryzLocalCredential]::ClearProcess()
        Remove-Item Env:NAURYZ_HEALTH_V3_EXECUTE, Env:NAURYZ_COMPACT_V4_EXECUTE -ErrorAction SilentlyContinue
    }
}

try {
    switch ($Action) {
        'OfflineCheck' {
            # Compile/check only. No CredRead, CredWrite, or provider request is executed.
            $fake = ConvertTo-SecureString 'offline-placeholder-only' -AsPlainText -Force
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToCoTaskMemUnicode($fake)
            try {
                if ([Runtime.InteropServices.Marshal]::PtrToStringUni($pointer) -cne 'offline-placeholder-only') { throw 'Secure marshaling check failed.' }
            } finally { [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($pointer); $fake.Dispose() }
            Write-Output 'PASS: native helper compiled, fake SecureString marshaling checked. No credential or provider accessed.'
        }
        'Status' { Write-Output ('Named Nauryz credential present: ' + [NauryzLocalCredential]::Exists()) }
        { $_ -in 'Store', 'SetupAndRun' } {
            if ([NauryzLocalCredential]::Exists()) {
                Write-Output 'Named Nauryz credential already exists; it was not overwritten.'
            } else {
                Write-Host 'Save existing Anthropic key for this Windows user on this computer. Input is hidden.'
                $secret = Read-Host 'Existing Anthropic API key' -AsSecureString
                try { [NauryzLocalCredential]::Store($secret) } finally { $secret.Dispose() }
                Write-Output 'Saved NauryzAI/Anthropic/LocalTests in Windows Credential Manager.'
            }
            if ($Action -eq 'SetupAndRun') { Invoke-NauryzApprovedTest }
        }
        'Run' { Invoke-NauryzApprovedTest }
        'RunCompactV4' { Invoke-NauryzApprovedTest -Test CompactV4 }
    }
} catch {
    # Never dump an exception object, request headers, or process environment.
    Write-Output 'Nauryz credential operation or test stopped. No automatic retry. Keep existing lock files.'
    exit 1
} finally { [NauryzLocalCredential]::ClearProcess() }
