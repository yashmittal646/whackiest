# Mirror desktop helper. Once a second it reports the active window's program, title and how long since
# the last key press or mouse move, as one line of JSON. It reads nothing else and keeps nothing.
# Commands on standard input: "focus <window>" brings a window forward, "min <window>" minimises it,
# "close <window>" asks it to close the normal way (a game can still ask to save first).
# It exits when Mirror closes its input.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class MirrorWin {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] struct Input { public uint size; public uint time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Input i);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static long Active() { return GetForegroundWindow().ToInt64(); }
  public static string Title(long h) { var s = new StringBuilder(512); GetWindowText(new IntPtr(h), s, 512); return s.ToString(); }
  public static uint Pid(long h) { uint p; GetWindowThreadProcessId(new IntPtr(h), out p); return p; }
  public static uint IdleSeconds() { var i = new Input(); i.size = (uint)Marshal.SizeOf(i); GetLastInputInfo(ref i); return unchecked((uint)Environment.TickCount - i.time) / 1000; }
  // Windows lets a program bring another window forward only just after a key press, so tap Alt first.
  public static void Focus(long h) { keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); var w = new IntPtr(h); if (IsIconic(w)) ShowWindow(w, 9); SetForegroundWindow(w); }
  public static void Minimise(long h) { ShowWindow(new IntPtr(h), 6); }
  public static void Close(long h) { PostMessage(new IntPtr(h), 0x0010, IntPtr.Zero, IntPtr.Zero); }
}
"@
$names = @{}
# Console.In waits even when asked not to, so read the raw input stream, which really doesn't.
$input_ = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $input_.ReadLineAsync()
while ($true) {
  if ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { exit 0 }
    $parts = $line.Split(' ')
    if ($parts.Length -eq 2) {
      if ($parts[0] -eq 'focus') { [MirrorWin]::Focus([long]$parts[1]) }
      elseif ($parts[0] -eq 'min') { [MirrorWin]::Minimise([long]$parts[1]) }
      elseif ($parts[0] -eq 'close') { [MirrorWin]::Close([long]$parts[1]) }
    }
    $pending = $input_.ReadLineAsync()
  }
  $h = [MirrorWin]::Active()
  $exe = ''
  if ($h -ne 0) {
    $procId = [MirrorWin]::Pid($h)
    if (-not $names.ContainsKey($procId)) {
      try { $names[$procId] = (Get-Process -Id $procId).ProcessName + '.exe' } catch { $names[$procId] = '' }
    }
    $exe = $names[$procId]
  }
  $out = @{ window = $h; exe = $exe; title = $(if ($h -ne 0) { [MirrorWin]::Title($h) } else { '' }); idle = [MirrorWin]::IdleSeconds() }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}
