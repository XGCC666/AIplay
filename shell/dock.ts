import { BrowserWindow, screen, desktopCapturer } from 'electron'
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { safeBounds } from './desktop'

export type DockLayoutMode = 'hub' | 'stage' | 'dock' | 'preview'

export type StageViewportRect = {
  x: number
  y: number
  width: number
  height: number
  visible: boolean
}

export type PhysRect = {
  x: number
  y: number
  width: number
  height: number
}

export type TargetWindowInfo = {
  hwnd: string
  title: string
  processName: string
  left: number
  top: number
  right: number
  bottom: number
  minimized: boolean
  maximized: boolean
  fullscreen: boolean
}

export type DockStatus = {
  layout: DockLayoutMode
  targetHwnd: string
  targetTitle: string
  targetFound: boolean
  targetMinimized: boolean
  embedded: boolean
  clippedWarning: boolean
  fullscreenWarning: boolean
  alwaysOnTop: boolean
  previewSourceId: string
  previewTitle: string
  stageBox: PhysRect | null
  message: string
}

/**
 * Pure bounding-box math: guarantees the embedded game window NEVER exceeds
 * the Hub's designated center stage frame (even when Hub is maximized or fullscreen).
 */
export function computeClampedStageRect(
  hubContentPhys: PhysRect,
  stageCssRect: { x: number; y: number; width: number; height: number },
  scaleFactor = 1,
  displayBoundsPhys?: PhysRect
): PhysRect {
  const s = scaleFactor > 0 ? scaleFactor : 1
  const rawX = Math.round(hubContentPhys.x + stageCssRect.x * s)
  const rawY = Math.round(hubContentPhys.y + stageCssRect.y * s)
  const rawW = Math.floor(stageCssRect.width * s)
  const rawH = Math.floor(stageCssRect.height * s)

  const hubRight = hubContentPhys.x + hubContentPhys.width
  const hubBottom = hubContentPhys.y + hubContentPhys.height

  let x = Math.max(hubContentPhys.x, Math.min(rawX, hubRight - 64))
  let y = Math.max(hubContentPhys.y, Math.min(rawY, hubBottom - 64))
  let maxW = Math.max(64, hubRight - x)
  let maxH = Math.max(64, hubBottom - y)

  if (displayBoundsPhys) {
    const dispRight = displayBoundsPhys.x + displayBoundsPhys.width
    const dispBottom = displayBoundsPhys.y + displayBoundsPhys.height
    x=Math.max(displayBoundsPhys.x,Math.min(x,dispRight-64),hubContentPhys.x)
    y=Math.max(displayBoundsPhys.y,Math.min(y,dispBottom-64),hubContentPhys.y)
    maxW=Math.max(1,Math.min(hubRight,dispRight)-x)
    maxH=Math.max(1,Math.min(hubBottom,dispBottom)-y)
  }

  return {
    x,
    y,
    width: Math.max(1,Math.min(rawW,maxW)),
    height: Math.max(1,Math.min(rawH,maxH)),
  }
}

export function getNativeHwndString(win: BrowserWindow): string {
  try {
    const buf = win.getNativeWindowHandle()
    if (buf.length >= 8) return buf.readBigInt64LE(0).toString()
    if (buf.length >= 4) return String(buf.readInt32LE(0))
  } catch {}
  return ''
}

export const HELPER_PS = `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public class HubWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
  [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtr")] public static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtr")] public static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect);
  [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
  public struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
  }

  [StructLayout(LayoutKind.Sequential)] public struct Placement {
    public int length, flags, showCmd, minX, minY, maxX, maxY;
    public RECT normal;
  }
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd, ref Placement placement);
  [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr hwnd, ref Placement placement);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);
  static bool SetClip(IntPtr g, IntPtr region) {
    if (region == IntPtr.Zero) return false;
    if (SetWindowRgn(g,region,true)!=0) return true;
    DeleteObject(region);
    return false;
  }
  public class SavedState {
    public uint Pid;
    public Placement Place;
    public int Style;
    public int ExStyle;
    public IntPtr Owner;
    public RECT Rect;
  }

  private static Dictionary<long, SavedState> _saved = new Dictionary<long, SavedState>();
  static Dictionary<long,uint> _selected = new Dictionary<long,uint>();

  public static void EnablePerMonitorDpi() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
  }

  public static IntPtr GetLongPtr(IntPtr hWnd, int idx) {
    if (IntPtr.Size == 8) return GetWindowLongPtr64(hWnd, idx);
    return new IntPtr(GetWindowLong(hWnd, idx));
  }

  public static IntPtr SetLongPtr(IntPtr hWnd, int idx, IntPtr val) {
    if (IntPtr.Size == 8) return SetWindowLongPtr64(hWnd, idx, val);
    return new IntPtr(SetWindowLong(hWnd, idx, val.ToInt32()));
  }

  public static RECT GetVisualRect(IntPtr hWnd) {
    RECT r;
    if (DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0 && (r.Right - r.Left) > 50) return r;
    GetWindowRect(hWnd, out r);
    return r;
  }

  public static bool IsFullscreen(IntPtr hWnd, RECT r) {
    IntPtr mon = MonitorFromWindow(hWnd, 2);
    if (mon == IntPtr.Zero) return false;
    MONITORINFO mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(mon, ref mi)) return false;
    int style = GetWindowLong(hWnd, -16);
    bool borderless = (style & 0x00C00000) == 0;
    return borderless && r.Left <= mi.rcMonitor.Left + 2 && r.Top <= mi.rcMonitor.Top + 2 &&
      r.Right >= mi.rcMonitor.Right - 2 && r.Bottom >= mi.rcMonitor.Bottom - 2;
  }

  public static string Inspect(long hwndVal) {
    IntPtr h = new IntPtr(hwndVal);
    if (!Selected(h)) return "{\\"exists\\":false}";
    bool vis = IsWindowVisible(h);
    bool min = IsIconic(h);
    bool max = IsZoomed(h);
    RECT r = GetVisualRect(h);
    bool fs = !min && IsFullscreen(h, r);
    int len = GetWindowTextLength(h);
    var sb = new StringBuilder(len + 1);
    if (len > 0) GetWindowText(h, sb, sb.Capacity);
    for(int i=0;i<sb.Length;i++) if(char.IsControl(sb[i])) sb[i]=' ';
    uint pid; GetWindowThreadProcessId(h, out pid);
    string pname = "";
    try { using (var p=Process.GetProcessById((int)pid)) { pname=p.ProcessName; } } catch {}
    string title = sb.ToString().Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"");
    pname = pname.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"");
    return string.Format("{{\\"exists\\":true,\\"visible\\":{0},\\"minimized\\":{1},\\"maximized\\":{2},\\"fullscreen\\":{3},\\"hwnd\\":\\"{4}\\",\\"title\\":\\"{5}\\",\\"processName\\":\\"{6}\\",\\"left\\":{7},\\"top\\":{8},\\"right\\":{9},\\"bottom\\":{10}}}",
      vis ? "true" : "false", min ? "true" : "false", max ? "true" : "false", fs ? "true" : "false",
      hwndVal, title, pname, r.Left, r.Top, r.Right, r.Bottom);
  }

  public static string Find(string[] hints, int excludePid) {
    string best = "{\\"found\\":false}";
    int bestScore = 0;
    EnumWindows((h, lp) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if ((int)pid == excludePid) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      var clsSb = new StringBuilder(128);
      GetClassName(h, clsSb, clsSb.Capacity);
      string clsName = clsSb.ToString();
      if (clsName.Equals("ConsoleWindowClass", StringComparison.OrdinalIgnoreCase) || clsName.Equals("CASCADIA_HOSTING_WINDOW_CLASS", StringComparison.OrdinalIgnoreCase)) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(h, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.IndexOf("Lovely", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      string pname = "";
    try { using (var p=Process.GetProcessById((int)pid)) { pname=p.ProcessName; } } catch {}
      RECT r = GetVisualRect(h);
      int w = r.Right - r.Left, ht = r.Bottom - r.Top;
      if (!IsIconic(h) && (w < 300 || ht < 200)) return true;
      int score = 0;
      foreach (string hint in hints) {
        if (string.IsNullOrWhiteSpace(hint)) continue;
        if (pname.Equals(hint, StringComparison.OrdinalIgnoreCase))
          score=Math.Max(score,title.IndexOf(hint,StringComparison.OrdinalIgnoreCase)>=0 ? 200 : 180);
      }
      if (score > 0 && w >= 640 && ht >= 400) score += 10;
      if (score>bestScore && (GetWindow(h,4)==IntPtr.Zero || _saved.ContainsKey(h.ToInt64()))) {
        _selected[h.ToInt64()]=pid;
        bestScore = score;
        best = Inspect(h.ToInt64());
      }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  static bool Selected(IntPtr h) {
    uint expected, pid;
    if (!IsWindow(h) || !_selected.TryGetValue(h.ToInt64(),out expected)) return false;
    GetWindowThreadProcessId(h,out pid);
    return expected==pid;
  }

  public static bool Focus(long hwndVal) {
    IntPtr h = new IntPtr(hwndVal);
    if (!Selected(h)) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    return SetForegroundWindow(h);
  }

  public static void Arrange(long hwndVal, int x, int y, int w, int h) {
    IntPtr ptr = new IntPtr(hwndVal);
    if (!Selected(ptr)) return;
    if (IsIconic(ptr) || IsZoomed(ptr)) ShowWindow(ptr,4);
    SetWindowPos(ptr,IntPtr.Zero,x,y,w,h,0x0054);
  }

  const int Frame = 0x00C00000 | 0x00040000 | 0x00020000 | 0x00010000 | 0x00080000;
  const int Popup = unchecked((int)0x80000000), ToolWindow = 0x80, AppWindow = 0x40000;
  const int ExtendedFrame = 0x1 | 0x100 | 0x200; // DLGMODALFRAME, WINDOWEDGE, CLIENTEDGE
  static bool Embedded(IntPtr g, IntPtr owner, int style, int ex) {
    // Windows normalizes edge bits when the caption changes. Compare only our invariants.
    return GetLongPtr(g,-8)==owner && (style & (Frame|Popup))==Popup && (ex & (ToolWindow|AppWindow))==ToolWindow;
  }

  public static void RevealBehindGame(long gameHwndVal, long hubHwndVal) {
    IntPtr g=new IntPtr(gameHwndVal), owner=new IntPtr(hubHwndVal);
    if (Selected(g) && GetLongPtr(g,-8)==owner && IsWindowVisible(owner) && !IsIconic(owner) && GetForegroundWindow()==g)
      SetWindowPos(owner,g,0,0,0,0,0x0213); // no move/size/activation/owner reorder
  }

  public static string Embed(long gameHwndVal, long hubHwndVal, int x, int y, int w, int h, bool visible) {
    IntPtr g = new IntPtr(gameHwndVal);
    IntPtr owner = new IntPtr(hubHwndVal);
    if (g == IntPtr.Zero || !IsWindow(g) || owner == IntPtr.Zero || !IsWindow(owner)) return "{\\"ok\\":false}";

    uint pid;
    GetWindowThreadProcessId(g,out pid);
    uint selectedPid;
    if (!_selected.TryGetValue(gameHwndVal,out selectedPid) || selectedPid!=pid) return "{\\"ok\\":false}";
    if (!_saved.ContainsKey(gameHwndVal)) {
      RECT origRect;
      Placement place=new Placement();
      place.length=Marshal.SizeOf(typeof(Placement));
      if(!GetWindowRect(g,out origRect) || !GetWindowPlacement(g,ref place)) return "{\\"ok\\":false}";
      _saved[gameHwndVal] = new SavedState {
        Pid=pid, Place=place,
        Style = GetWindowLong(g, -16),
        ExStyle = GetWindowLong(g, -20),
        Owner = GetLongPtr(g, -8),
        Rect = origRect
      };
    }

    if (_saved[gameHwndVal].Pid!=pid) return "{\\"ok\\":false}";
    if(IsIconic(g)||IsZoomed(g)) ShowWindow(g,4);

    int curStyle = GetWindowLong(g, -16);
    int curEx = GetWindowLong(g, -20);
    bool styleChanged = !Embedded(g,owner,curStyle,curEx);
    if (styleChanged) {
      SetWindowLong(g, -16, (curStyle & ~Frame) | Popup | 0x10000000);
      SetWindowLong(g, -20, (curEx & ~(ExtendedFrame|AppWindow)) | ToolWindow);
      SetLongPtr(g, -8, owner);
      if(!Embedded(g,owner,GetWindowLong(g,-16),GetWindowLong(g,-20))) return "{\\"ok\\":false}";
    }

    if (!visible) {
      // Mask out all pixels and input while keeping the window non-minimized AND keeping its resolution intact!
      IntPtr emptyRgn = CreateRectRgn(0, 0, 0, 0);
      if(!SetClip(g,emptyRgn)) return "{\\"ok\\":false}";
      if(styleChanged && !SetWindowPos(g,IntPtr.Zero,0,0,0,0,0x0037)) return "{\\"ok\\":false}";
      return "{\\"ok\\":true,\\"clipped\\":false,\\"hidden\\":true}";
    }

    // Place strictly inside the Hub stage box, glued immediately above Hub in Z-order (never jumping over other apps!)
    IntPtr aboveOwner = GetWindow(owner, 3); // GW_HWNDPREV
    bool inOrder = aboveOwner == g;
    uint flags = 0x0010 | 0x0040; // SWP_NOACTIVATE | SWP_SHOWWINDOW
    if (inOrder) { flags |= 0x0004 | 0x0200; aboveOwner=IntPtr.Zero; } // no z-order mutation when already adjacent
    if (styleChanged) flags |= 0x0020; // SWP_FRAMECHANGED
    if(!SetWindowPos(g, aboveOwner, x, y, w, h, flags)) return "{\\"ok\\":false}";

    RECT actual;
    if(!GetWindowRect(g, out actual)) return "{\\"ok\\":false}";
    int aw = actual.Right - actual.Left;
    int ah = actual.Bottom - actual.Top;

    // If game chose a smaller fixed resolution, center it inside the frame without ever exceeding the frame
    if ((aw < w - 4 || ah < h - 4) && aw <= w && ah <= h) {
      int cx = x + Math.Max(0, (w - aw) / 2);
      int cy = y + Math.Max(0, (h - ah) / 2);
      if(!SetWindowPos(g, IntPtr.Zero, cx, cy, Math.Min(aw, w), Math.Min(ah, h), 0x0254)) return "{\\"ok\\":false}";
      SetWindowRgn(g, IntPtr.Zero, true);
      return string.Format("{{\\"ok\\":true,\\"clipped\\":false,\\"actualW\\":{0},\\"actualH\\":{1}}}", aw, ah);
    }

    // If game physically resisted shrinking below the stage frame, hard-clip it to the exact stage box!
    if (aw > w + 2 || ah > h + 2) {
      IntPtr clipRgn = CreateRectRgn(0, 0, w, h);
      if(!SetClip(g,clipRgn)) return "{\\"ok\\":false}";
      return string.Format("{{\\"ok\\":true,\\"clipped\\":true,\\"actualW\\":{0},\\"actualH\\":{1}}}", aw, ah);
    }

    SetWindowRgn(g, IntPtr.Zero, true);
    return string.Format("{{\\"ok\\":true,\\"clipped\\":false,\\"actualW\\":{0},\\"actualH\\":{1}}}", aw, ah);
  }

  public static string Release(long gameHwndVal) {
    IntPtr g = new IntPtr(gameHwndVal);
    if (g == IntPtr.Zero || !IsWindow(g)) {
      _saved.Remove(gameHwndVal);
      return "{\\"ok\\":true}";
    }
    SavedState st;
    uint pid;
    GetWindowThreadProcessId(g,out pid);
    if (!_saved.TryGetValue(gameHwndVal,out st) || st.Pid!=pid) return "{\\"ok\\":false}";
    SetWindowRgn(g,IntPtr.Zero,true);
    SetLongPtr(g,-8,st.Owner);
    // Restore the caption before its extended edge bits, and taskbar semantics before placement.
    // Let SetWindowPlacement perform the actual minimize/maximize transition.
    const int ShowState=0x21000000;
    SetWindowLong(g,-16,(st.Style & ~ShowState) | (GetWindowLong(g,-16) & ShowState));
    SetWindowLong(g,-20,st.ExStyle);
    Placement place=st.Place;
    // Restore normal bounds without activation. Preserve maximized geometry and style separately.
    place.showCmd=place.showCmd==2 ? 7 : (place.showCmd==3 ? 3 : 4);
    if(!SetWindowPlacement(g,ref place)) return "{\\"ok\\":false}";
    RECT r=st.Rect;
    uint flags=0x0010|0x0020|0x0004|0x0200;
    if(place.showCmd==7 || place.showCmd==3)flags|=0x0003;
    if(!SetWindowPos(g,IntPtr.Zero,r.Left,r.Top,r.Right-r.Left,r.Bottom-r.Top,flags)) return "{\\"ok\\":false}";
    if(GetLongPtr(g,-8)!=st.Owner || ((GetWindowLong(g,-16)^st.Style)&(Frame|Popup))!=0 ||
       ((GetWindowLong(g,-20)^st.ExStyle)&(AppWindow|ToolWindow|ExtendedFrame))!=0) return "{\\"ok\\":false}";
    _saved.Remove(gameHwndVal);
    return "{\\"ok\\":true}";
  }
  public static void RestoreAll() {
    foreach(long hwnd in new List<long>(_saved.Keys)) {
      try { Release(hwnd); } catch {}
    }
  }
}
"@
[HubWin32]::EnablePerMonitorDpi()
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Write-Output '{"ready":true}'
try {
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  try {
    $req = $line | ConvertFrom-Json
    if ($req.cmd -eq 'find') {
      $hints = @($req.hints | ForEach-Object { [string]$_ })
      Write-Output ([HubWin32]::Find($hints, [int]$req.excludePid))
    } elseif ($req.cmd -eq 'inspect') {
      Write-Output ([HubWin32]::Inspect([long]$req.hwnd))
    } elseif ($req.cmd -eq 'focus') {
      if ([HubWin32]::Focus([long]$req.hwnd)) { Write-Output '{"ok":true}' } else { Write-Output '{"ok":false}' }
    } elseif ($req.cmd -eq 'arrange') {
      [HubWin32]::Arrange([long]$req.hwnd, [int]$req.x, [int]$req.y, [int]$req.w, [int]$req.h)
      Write-Output '{"ok":true}'
    } elseif ($req.cmd -eq 'embed') {
      $result = [HubWin32]::Embed([long]$req.hwnd, [long]$req.ownerHwnd, [int]$req.x, [int]$req.y, [int]$req.w, [int]$req.h, [bool]$req.visible)
      if ($req.reveal -and ($result | ConvertFrom-Json).ok) { [HubWin32]::RevealBehindGame([long]$req.hwnd, [long]$req.ownerHwnd) }
      Write-Output $result
    } elseif ($req.cmd -eq 'release') {
      Write-Output ([HubWin32]::Release([long]$req.hwnd))
    } else {
      Write-Output '{"error":"unknown"}'
    }
  } catch {
    Write-Output '{"error":"failed"}'
  }
}
} finally { [HubWin32]::RestoreAll() }
`

const COMPANION_WIDTH = 388

export class WindowDock {
  private proc?: ChildProcessWithoutNullStreams
  private rl?: readline.Interface
  private readyPromise?: Promise<void>
  private queue: Array<(line: string) => void> = []
  private pollTimer?: NodeJS.Timeout
  private savedHubBounds?: Electron.Rectangle
  private layout: DockLayoutMode = 'hub'
  private targetHwnd = ''
  private targetTitle = ''
  private targetFound = false
  private targetMinimized = false
  private embedded = false
  private clippedWarning = false
  private fullscreenWarning = false
  private alwaysOnTop = false
  private previewSourceId = ''
  private previewTitle = ''
  private message = ''
  private lastAppliedBounds = ''
  private lastStageApplyKey = ''
  private minimizedByTarget = false
  private lastHints: string[] = []
  private stageViewport: StageViewportRect = { x: 16, y: 110, width: 880, height: 690, visible: true }
  private stageMeasured = false
  private lastStageBox: PhysRect | null = null
  private syncingStage = false
  private releasing?: Promise<void>
  private resync=false
  private disposed=false
  private viewEpoch=0
  private shutdown?:Promise<void>

  constructor(
    private getWin: () => BrowserWindow | undefined,
    private onChange: () => void,
    private disabled = false,
    private onTargetClosed?: () => void
  ) {}

  status(): DockStatus {
    return {
      layout: this.layout,
      targetHwnd: this.targetHwnd,
      targetTitle: this.targetTitle,
      targetFound: this.targetFound,
      targetMinimized: this.targetMinimized,
      embedded: this.embedded,
      clippedWarning: this.clippedWarning,
      fullscreenWarning: this.fullscreenWarning,
      alwaysOnTop: this.alwaysOnTop,
      previewSourceId: this.previewSourceId,
      previewTitle: this.previewTitle,
      stageBox: this.lastStageBox,
      message: this.message,
    }
  }

  private helperFilePath = ''

  hubBounds() {
    if (this.layout==='dock') return this.savedHubBounds
    const win=this.getWin()
    return win && !win.isDestroyed() ? win.getNormalBounds() : undefined
  }

  private restoreHub(win:BrowserWindow) {
    const bounds=safeBounds(this.savedHubBounds,screen.getPrimaryDisplay().workArea,screen.getAllDisplays().map(d=>d.workArea))
    win.setMinimumSize(Math.min(960,bounds.width),Math.min(640,bounds.height))
    win.setBounds(bounds)
    this.lastAppliedBounds=''
  }

  private ensureHelper(): Promise<void> {
    if (this.disabled || process.platform !== 'win32') return Promise.resolve()
    if (this.readyPromise) return this.readyPromise
    this.readyPromise = new Promise((resolve, reject) => {
      try {
        this.helperFilePath = path.join(os.tmpdir(), 'indie-ai-hub-win32-'+require('node:crypto').randomUUID()+'.ps1')
        fs.writeFileSync(this.helperFilePath, '\uFEFF' + HELPER_PS, {encoding:'utf8',flag:'wx'})
      } catch (err) {
        reject(err)
        return
      }
      const proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.helperFilePath],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      )
      this.proc = proc
      const rl = readline.createInterface({ input: proc.stdout })
      this.rl = rl
      proc.stderr.resume()
      let initialized=false
      const startupTimer=setTimeout(()=>{
        reject(Error('窗口助手启动超时'))
        proc.stdin.end()
        proc.kill()
      },10000)
      proc.stdin.on('error',()=>{ if(!initialized)reject(Error('窗口助手管道断开')) })
      rl.on('line', line => {
        if(this.proc!==proc)return
        if (!initialized) {
          if(!line.includes('"ready":true')) return
          clearTimeout(startupTimer)
          initialized=true
          resolve()
          return
        }
        const cb = this.queue.shift()
        cb?.(line)
      })
      proc.once('close',()=>{
        clearTimeout(startupTimer)
        if(!initialized)reject(Error('窗口助手启动未完成'))
        if(this.proc!==proc)return
        if(this.helperFilePath)try{fs.unlinkSync(this.helperFilePath)}catch{}
        this.proc = undefined
        this.readyPromise = undefined
        while (this.queue.length) this.queue.shift()?.('{"exists":false}')
      })
      proc.on('error', err => {
        if (!initialized) reject(err)
      })
    })
    const started=this.readyPromise
    void started.catch(()=>{if(this.readyPromise===started && !this.proc)this.readyPromise=undefined})
    return started
  }

  private async rpc(req: any): Promise<any> {
    if (this.disabled || process.platform !== 'win32') return { exists: false, found: false, ok: false }
    if(this.disposed && req.cmd!=='release')return {ok:false}
    try {
      await this.ensureHelper()
      if ((this.disposed && req.cmd!=='release') || !this.proc?.stdin.writable) return {exists:false,found:false,ok:false}
      return await new Promise<any>(resolve => {
        const proc=this.proc!
        const timer=setTimeout(()=>{
          // Retire the FIFO as a unit. A late reply cannot satisfy the next request.
          proc.stdin.end()
          if(proc===this.proc) while(this.queue.length)this.queue.shift()?.('{"ok":false}')
          const retire=setTimeout(()=>{if(this.proc===proc) proc.kill()},2500)
          proc.once('close',()=>clearTimeout(retire))
        },2500)
        this.queue.push(line => {
          clearTimeout(timer)
          try { resolve(JSON.parse(line)) } catch { resolve({ exists: false, found: false, ok: false }) }
        })
        this.proc!.stdin.write(JSON.stringify(req) + '\n')
      })
    } catch {
      return { exists: false, found: false, ok: false }
    }
  }

  async findGameWindow(hints: string[]): Promise<TargetWindowInfo | null> {
    if (!hints.length) return null
    const res = await this.rpc({ cmd: 'find', hints, excludePid: process.pid })
    if (!res?.exists) return null
    return res as TargetWindowInfo
  }

  async hasEmbeddedWindow() {
    const hwnd=this.targetHwnd,epoch=this.viewEpoch
    if (!hwnd || !this.embedded || !this.lastStageApplyKey || this.disposed) return false
    const info=await this.rpc({cmd:'inspect',hwnd})
    return !!info?.exists && this.embedded && epoch===this.viewEpoch && this.targetHwnd===hwnd
  }

  private computeCurrentStagePhys(): PhysRect | null {
    const win = this.getWin()
    if (!win || win.isDestroyed()) return null
    const contentDip = win.getContentBounds()
    const disp = screen.getDisplayMatching(contentDip)
    const scale = disp.scaleFactor || 1
    const contentPhys = screen.dipToScreenRect(win, contentDip)
    const dispPhys = screen.dipToScreenRect(win, disp.bounds)
    const cssBox =
      this.stageMeasured && this.stageViewport.width >= 200 && this.stageViewport.height >= 160
        ? this.stageViewport
        : {
            x: 16,
            y: 110,
            width: Math.max(320, contentDip.width - 384 - 46),
            height: Math.max(240, contentDip.height - 122),
          }
    return computeClampedStageRect(contentPhys, cssBox, scale, dispPhys)
  }

  async updateStageViewport(rect: StageViewportRect) {
    if (!rect || typeof rect !== 'object') return
    const nextVisible = Boolean(rect.visible)
    if ([rect.x,rect.y,rect.width,rect.height].every(Number.isFinite) && rect.width >= 200 && rect.height >= 160) {
      this.stageViewport = {
        x: Math.max(0, Math.round(rect.x || 0)),
        y: Math.max(0, Math.round(rect.y || 0)),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        visible: nextVisible,
      }
      this.stageMeasured = true
    } else {
      // Preserve last valid frame coordinates; only update visibility when switching to non-stage tabs
      this.stageViewport = { ...this.stageViewport, visible: nextVisible }
    }
    if (this.layout === 'stage' && this.embedded) {
      await this.syncStageNow()
    }
  }

  /**
   * Default unified mode: embeds the live game window directly INSIDE the Workbench's center stage box,
   * removing its titlebar & separate taskbar button, and strictly clamping it inside the frame bounds.
   */
  async embedInStage(hints: string[], reveal = false): Promise<DockStatus> {
    const epoch=++this.viewEpoch
    const win = this.getWin()
    if (!win || win.isDestroyed()) return this.status()
    clearInterval(this.pollTimer)

    // If coming from narrow dock strip, restore full Hub window first
    if (this.layout === 'dock') {
      win.setAlwaysOnTop(false)
      this.restoreHub(win)
    }

    this.lastHints = hints.slice()
    const found = await this.findGameWindow(hints)
    if (this.releasing) await this.releasing
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    if (!found) {
      await this.releaseEmbedded()
      if (this.disposed || epoch!==this.viewEpoch) return this.status()
      this.targetFound = false
      this.embedded = false
      this.targetHwnd = ''
      this.targetTitle = ''
      this.layout='hub'
      this.previewSourceId=this.previewTitle=''
      this.message = '尚未检测到运行中的游戏窗口，请等窗口出现后再嵌入'
      this.onChange()
      return this.status()
    }

    // Release previous embedded HWND if switching to a different game
    if (this.embedded && this.targetHwnd && this.targetHwnd !== found.hwnd) {
      await this.releaseEmbedded()
      if (this.disposed || epoch!==this.viewEpoch) return this.status()
    }

    this.targetHwnd = found.hwnd
    this.targetTitle = found.title
    this.targetFound = true
    this.targetMinimized = false
    this.layout = 'stage'
    this.embedded = true
    this.previewSourceId = ''
    this.previewTitle = ''
    this.lastStageApplyKey = ''
    this.lastStageBox=null

    await this.syncStageNow(true,reveal)
    if(this.disposed || epoch!==this.viewEpoch) return this.status()
    if(!this.lastStageApplyKey && !this.syncingStage) {
      await this.releaseEmbedded()
      if(this.disposed || epoch!==this.viewEpoch) return this.status()
      this.layout='hub'
      this.targetFound=false
      this.targetHwnd=this.targetTitle=''
    } else if(this.embedded)this.startPolling()
    this.onChange()
    return this.status()
  }

  async syncStageNow(force = false, reveal = false): Promise<void> {
    if (this.disposed || this.layout!=='stage'||!this.embedded||!this.targetHwnd)return
    if(this.syncingStage){this.resync=true;return}
    const epoch=this.viewEpoch
    const target=this.targetHwnd
    const win = this.getWin()
    if (!win || win.isDestroyed()) return
    const hubHwnd = getNativeHwndString(win)
    if (!hubHwnd) return

    const hubMinimized = win.isMinimized() || !win.isVisible()
    const visible = !hubMinimized && this.stageViewport.visible
    const phys = this.computeCurrentStagePhys()
    if (!phys) return

    const key = `${this.targetHwnd}|${phys.x},${phys.y},${phys.width},${phys.height}|${visible}`
    if (!force && key === this.lastStageApplyKey) return

    this.syncingStage = true
    try {
      const res = await this.rpc({
        cmd: 'embed',
        hwnd: this.targetHwnd,
        ownerHwnd: hubHwnd,
        x: phys.x,
        y: phys.y,
        w: phys.width,
        h: phys.height,
        visible,
        reveal: reveal && !hubMinimized,
      })
      if (this.disposed || epoch!==this.viewEpoch || this.targetHwnd!==target || !this.embedded) return
      if(res?.ok){
        this.lastStageApplyKey = key
        this.lastStageBox = phys
        const clipped = Boolean(res.clipped)
        if (clipped !== this.clippedWarning) {
          this.clippedWarning = clipped
          this.onChange()
        }
        this.message = clipped
          ? `已嵌入工作台画框（已锁定最大边界 ${phys.width}×${phys.height}；若画面裁切请在游戏设置内选窗口化）`
          : `已嵌入工作台专属画框：${this.targetTitle}（${phys.width}×${phys.height}）`
      } else {
        this.lastStageApplyKey=''
        this.message='未能确认窗口身份或位置，请重新嵌入'
      }
    } finally {
      this.syncingStage = false
      if(this.resync){this.resync=false;await this.syncStageNow(true)}
    }
  }

  async releaseEmbedded(): Promise<void> {
    if (this.releasing) return this.releasing
    if (!this.embedded || !this.targetHwnd) {
      this.embedded = false
      return
    }
    const hwnd = this.targetHwnd
    this.embedded = false
    this.clippedWarning = false
    this.lastStageApplyKey = ''
    this.lastStageBox = null
    // A disconnect and quit can arrive in the same tick. Both must await the same reply.
    this.releasing = this.rpc({ cmd: 'release', hwnd }).then(async ack => {
      if (!ack?.ok) {
        this.message = '窗口还原未确认，正在通过管道退出恢复'
        // Wait for RestoreAll and FIFO retirement before looking for an independent window.
        const proc=this.proc
        if(proc) await new Promise<void>(resolve=>{
          const limit=setTimeout(resolve,2500)
          proc.once('close',()=>{clearTimeout(limit);resolve()})
          proc.stdin.end()
        })
      }
    })
    try { await this.releasing } finally { this.releasing = undefined }
  }

  async dockToGame(hints: string[], arrangeSideBySide = false): Promise<DockStatus> {
    const epoch=++this.viewEpoch
    clearInterval(this.pollTimer)
    const win = this.getWin()
    if (!win || win.isDestroyed()) return this.status()
    await this.releaseEmbedded()
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    if (this.layout !== 'dock') {
      this.savedHubBounds = win.getNormalBounds()
    }
    this.lastHints = hints.slice()
    const found = await this.findGameWindow(hints)
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    if (!found) {
      this.targetFound = false
      this.targetHwnd = ''
      this.targetTitle = ''
      this.message = '尚未检测到运行中的游戏窗口'
      return this.undockToHub()
    }
    this.targetHwnd = found.hwnd
    this.targetTitle = found.title
    this.targetFound = true
    this.layout = 'dock'
    this.previewSourceId = ''
    this.previewTitle = ''
    if (arrangeSideBySide && !found.fullscreen) {
      await this.arrangeGameLeft(found)
    }
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    const refreshed = await this.rpc({ cmd: 'inspect', hwnd: this.targetHwnd })
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    this.applyCompanionBounds(refreshed?.exists ? refreshed : found)
    this.startPolling()
    this.onChange()
    return this.status()
  }

  private async arrangeGameLeft(target: TargetWindowInfo) {
    const win = this.getWin()
    if (!win || win.isDestroyed()) return
    const dip = screen.screenToDipRect(win, {
      x: target.left,
      y: target.top,
      width: Math.max(400, target.right - target.left),
      height: Math.max(300, target.bottom - target.top),
    })
    const disp = screen.getDisplayMatching(dip)
    const wa = disp.workArea
    const width = Math.min(wa.width, Math.max(760, wa.width - COMPANION_WIDTH - 4))
    const phys = screen.dipToScreenRect(win, {...wa, width})
    await this.rpc({cmd:'arrange',hwnd:target.hwnd,x:phys.x,y:phys.y,w:phys.width,h:phys.height})
  }

  private applyCompanionBounds(info: TargetWindowInfo) {
    const win = this.getWin()
    if (!win || win.isDestroyed()) return
    if (info.minimized) {
      if (!win.isMinimized()) {
        this.minimizedByTarget = true
        win.minimize()
      }
      return
    }
    if (this.minimizedByTarget && win.isMinimized()) {
      this.minimizedByTarget = false
      win.restore()
    }
    const physW = Math.max(300, info.right - info.left)
    const physH = Math.max(300, info.bottom - info.top)
    const gameDip = screen.screenToDipRect(win, { x: info.left, y: info.top, width: physW, height: physH })
    const disp = screen.getDisplayMatching(gameDip)
    const wa = disp.workArea

    this.fullscreenWarning = Boolean(info.fullscreen)
    const barW = Math.min(wa.width, COMPANION_WIDTH, Math.max(340, Math.floor(wa.width * 0.3)))
    const barH = Math.min(wa.height, Math.max(540, gameDip.height))
    let barX = gameDip.x + gameDip.width + 2
    if (barX + barW > wa.x + wa.width) {
      if (gameDip.x - barW - 2 >= wa.x) barX = gameDip.x - barW - 2
      else barX = wa.x + wa.width - barW
    }
    barX=Math.max(wa.x,barX)
    const barY = Math.max(wa.y, Math.min(gameDip.y, wa.y + wa.height - barH))
    const key = `${barX},${barY},${barW},${barH}`
    if (key !== this.lastAppliedBounds) {
      this.lastAppliedBounds = key
      win.setMinimumSize(Math.min(330,barW), Math.min(520,barH))
      win.setBounds({ x: Math.round(barX), y: Math.round(barY), width: Math.round(barW), height: Math.round(barH) }, false)
    }
    win.setAlwaysOnTop(this.alwaysOnTop, 'floating')
    this.message = `独立侧栏贴合：${info.title}`
  }

  private startPolling() {
    clearInterval(this.pollTimer)
    const epoch=this.viewEpoch
    let busy=false
    const current=()=>!this.disposed && epoch===this.viewEpoch
    const poll=async()=>{
      if (this.layout === 'stage' && this.embedded) {
        const hwnd=this.targetHwnd
        const info=await this.rpc({cmd:'inspect',hwnd})
        if(!current()||!this.embedded||this.targetHwnd!==hwnd)return
        if (!info?.exists) {
          const refound = this.lastHints.length ? await this.findGameWindow(this.lastHints) : null
          if(!current()||!this.embedded||this.targetHwnd!==hwnd)return
          if (refound) {
            this.targetHwnd = refound.hwnd
            this.targetTitle = refound.title
            this.lastStageApplyKey = ''
            await this.syncStageNow(true)
            this.onChange()
            return
          }
          await this.releaseEmbedded()
          if(!current())return
          this.targetFound = false
          this.targetHwnd = ''
          this.targetTitle = ''
          this.layout = 'hub'
          this.message = '游戏窗口已关闭，已自动退出画框嵌入'
          clearInterval(this.pollTimer)
          this.onChange()
          this.onTargetClosed?.()
          return
        }
        this.targetTitle = info.title || this.targetTitle
        // If game drifted outside stage box or got minimized, snap it back strictly inside!
        const expected = this.computeCurrentStagePhys()
        const drifted =
          info.minimized ||
          (expected &&
            this.stageViewport.visible &&
            (Math.abs(info.left - expected.x - Math.max(0,(expected.width-info.right+info.left)/2)) > 4 ||
              Math.abs(info.top - expected.y - Math.max(0,(expected.height-info.bottom+info.top)/2)) > 4 ||
              (!this.clippedWarning && (info.right-info.left > expected.width+6 || info.bottom-info.top > expected.height+6))))
        await this.syncStageNow(Boolean(drifted))
        return
      }

      if (this.layout === 'preview') {
        const info = await this.rpc({ cmd: 'inspect', hwnd: this.targetHwnd })
        if(!current())return
        if (!info?.exists) {
          this.targetFound = false
          this.targetHwnd = ''
          this.targetTitle = ''
          this.previewSourceId = ''
          this.previewTitle = ''
          this.targetMinimized = false
          this.layout = 'hub'
          this.message = '游戏窗口已关闭，已自动退出只读预览'
          clearInterval(this.pollTimer)
          this.onChange()
          this.onTargetClosed?.()
          return
        }
        const min = Boolean(info.minimized)
        if (min !== this.targetMinimized) {
          this.targetMinimized = min
          this.message = min
            ? '游戏窗口已最小化，Windows 会暂停最小化窗口画面更新；建议点「嵌入工作台画框」彻底解决'
            : `只读实时预览：${info.title || this.previewTitle}`
          this.onChange()
        }
        return
      }

      if (this.layout === 'dock') {
        const info = await this.rpc({ cmd: 'inspect', hwnd: this.targetHwnd })
        if(!current())return
        if (!info?.exists) {
          const refound = this.lastHints.length ? await this.findGameWindow(this.lastHints) : null
          if(!current())return
          if (refound) {
            this.targetHwnd = refound.hwnd
            this.targetTitle = refound.title
            this.applyCompanionBounds(refound)
            return
          }
          this.targetFound = false
          this.targetHwnd = ''
          this.targetTitle = ''
          this.message = '目标游戏窗口已关闭，已恢复工作台'
          await this.undockToHub()
          this.onTargetClosed?.()
          return
        }
        this.targetTitle = info.title || this.targetTitle
        this.applyCompanionBounds(info)
      }
    }
    this.pollTimer = setInterval(()=>{
      if(busy || !current() || !this.targetHwnd)return
      busy=true
      void poll().catch(()=>{
        if(current()) this.message='窗口状态暂时无法读取，正在重试'
      }).finally(()=>{busy=false})
    },240)
  }

  async enablePreviewMode(hints: string[]): Promise<DockStatus> {
    const epoch=++this.viewEpoch
    clearInterval(this.pollTimer)
    await this.releaseEmbedded()
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    const win = this.getWin()
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(false)
      if (this.layout === 'dock') this.restoreHub(win)
    }
    this.layout = 'preview'
    this.previewSourceId=this.previewTitle=''
    this.lastAppliedBounds = ''
    try {
      this.lastHints = hints.slice()
      const found = await this.findGameWindow(hints)
      if (this.disposed || epoch!==this.viewEpoch) return this.status()
      this.targetFound=false
      this.targetHwnd=''
      this.targetTitle=''
      if (found) {
        this.targetHwnd = found.hwnd
        this.targetTitle = found.title
        this.targetFound = true
        this.targetMinimized = Boolean(found.minimized)
      }
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } })
      if (this.disposed || epoch!==this.viewEpoch) return this.status()
      const matched=found && sources.find(s=>s.id.split(':')[1]===String(found.hwnd))
      if (matched) {
        this.previewSourceId = matched.id
        this.previewTitle = matched.name
        this.message = `只读实时预览：${matched.name}（最小化游戏会暂停刷新，推荐使用「嵌入工作台画框」）`
      } else {
        this.previewSourceId = ''
        this.previewTitle = ''
        this.message = '未找到可捕获的游戏画面，建议使用「嵌入工作台画框」直接运行真游戏'
      }
      if(matched) this.startPolling()
      else return this.undockToHub()
    } catch {
      if (this.disposed || epoch!==this.viewEpoch) return this.status()
      this.previewSourceId = ''
      this.message = '系统未授予画面捕获权限，请使用「嵌入工作台画框」'
      return this.undockToHub()
    }
    this.onChange()
    return this.status()
  }

  async undockToHub(): Promise<DockStatus> {
    const epoch=++this.viewEpoch
    clearInterval(this.pollTimer)
    await this.releaseEmbedded()
    if (this.disposed || epoch!==this.viewEpoch) return this.status()
    const win = this.getWin()
    const wasDock = this.layout === 'dock'
    this.layout = 'hub'
    this.targetHwnd=this.targetTitle=''
    this.targetFound=false
    const restoreMinimized=this.minimizedByTarget
    this.minimizedByTarget=false
    this.previewSourceId = ''
    this.previewTitle = ''
    this.fullscreenWarning = false
    this.targetMinimized = false
    this.lastAppliedBounds = ''
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(false)
      if (restoreMinimized && win.isMinimized()) win.restore()
      if (wasDock) this.restoreHub(win)
    }
    this.onChange()
    return this.status()
  }

  setAlwaysOnTop(on: boolean) {
    this.alwaysOnTop = Boolean(on)
    const win = this.getWin()
    if (this.layout === 'dock' && win && !win.isDestroyed()) {
      win.setAlwaysOnTop(this.alwaysOnTop, 'floating')
    }
    this.onChange()
  }

  async focusGameWindow(hints: string[] = []): Promise<boolean> {
    const epoch=this.viewEpoch
    if (!this.targetHwnd && hints.length) {
      const f = await this.findGameWindow(hints)
      if(this.disposed || epoch!==this.viewEpoch)return false
      if (f) this.targetHwnd = f.hwnd
    }
    if (!this.targetHwnd) return false
    const res = await this.rpc({ cmd: 'focus', hwnd: this.targetHwnd })
    if(this.disposed || epoch!==this.viewEpoch || !res?.ok)return false
    this.targetMinimized = false
    return Boolean(res?.ok)
  }

  async arrangeSideBySide(hints: string[]): Promise<DockStatus> {
    return this.dockToGame(hints, true)
  }

  dispose(){
    return this.shutdown ??= this.shutdownHelper()
  }

  private async shutdownHelper(){
    this.viewEpoch++
    this.disposed=true
    clearInterval(this.pollTimer)
    let releaseLimit:NodeJS.Timeout | undefined
    try {
      await Promise.race([this.releaseEmbedded(),new Promise<void>(resolve=>{releaseLimit=setTimeout(resolve,2700)})])
    } finally {clearTimeout(releaseLimit)}
    const proc=this.proc
    if(proc)await new Promise<void>(resolve=>{
      const timeout=setTimeout(()=>{
        if(this.proc===proc) proc.kill()
        resolve()
      },2500)
      proc.once('close',()=>{clearTimeout(timeout);resolve()})
      proc.stdin.end()
    })
    this.rl?.close()
    while(this.queue.length) this.queue.shift()?.('{"ok":false}')
    if (this.helperFilePath) {
      try { fs.unlinkSync(this.helperFilePath) } catch {}
      this.helperFilePath = ''
    }
    this.proc = undefined
  }
}
