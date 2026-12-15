# Mirror desktop helper. Once a second it reports the active window's program, title and how long since
# the last key press or mouse move, and whether sound is playing, as one line of JSON. It reads nothing else and keeps nothing.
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
  // How loud the speakers are right now (0-1): watching a video means no typing, so sound counts as being here.
  // Only the level is read, never the sound itself.
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator {}
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IEnumerator { int EnumAudioEndpoints(); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMeter { [PreserveSig] int GetPeakValue(out float peak); }
  public static bool Sound() {
    try {
      IDevice d; if (((IEnumerator)new Enumerator()).GetDefaultAudioEndpoint(0, 1, out d) != 0) return false;
      Guid iid = typeof(IMeter).GUID; object o; d.Activate(ref iid, 23, IntPtr.Zero, out o);
      float p; ((IMeter)o).GetPeakValue(out p); return p > 0.001f;
    } catch { return false; }
  }
}
"@
$names = @{}; $games = @{}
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
    # Keyed by window and process: Windows reuses process ids, so a new program must not inherit an old one's name.
    $key = "$h/$procId"
    if (-not $names.ContainsKey($key)) {
      if ($names.Count -gt 300) { $names.Clear(); $games.Clear() }
      try { $p = Get-Process -Id $procId; $names[$key] = $p.ProcessName + '.exe'; $games[$key] = [bool]($p.Path -match '\\(steamapps\\common|XboxGames|Epic Games|EA Games|Riot Games|GOG Galaxy\\Games|Ubisoft Game Launcher\\games)\\') } catch { $names[$key] = ''; $games[$key] = $false }
    }
    $exe = $names[$key]
  }
  # Only whether the program sits in a game library folder is reported, never its path.
  $out = @{ window = $h; exe = $exe; game = $(if ($h -ne 0) { $games[$key] } else { $false }); title = $(if ($h -ne 0) { [MirrorWin]::Title($h) } else { '' }); idle = [MirrorWin]::IdleSeconds(); sound = [MirrorWin]::Sound() }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}
