'use strict';
/*
 * Controle da tela da aula (0.54.1) — o professor mexe no slide de dentro do Andrômeda, gravando.
 *
 * O Gravar aula captura um monitor ou uma janela (PowerPoint, navegador, PDF). Com "Controlar a tela", o clique no monitor da
 * aula vira um clique de verdade naquele ponto da janela capturada; a rodinha rola; as setas, Page Up/Down, Espaço, Home/End,
 * Esc, F5, B e W vão para a janela (passar slide, voltar, tela preta do PowerPoint). Depois de cada comando o foco volta para a
 * mesa, e o professor continua operando o Andrômeda.
 *
 * Como: no Windows, uma ajudante em PowerShell (sempre aberta enquanto a mesa roda) com as funções do próprio Windows
 * (SetForegroundWindow, SendInput, DwmGetWindowAttribute). Nada é instalado. Em outros sistemas o controle fica indisponível
 * e a mesa avisa.
 *
 * Alvo: o que a mesa capturou (o main.cjs avisa a cada escolha). Janela = o identificador dela (HWND, que o Electron põe no
 * id "window:HWND:0"); monitor = os limites daquele monitor, já em pixels reais.
 */
const { spawn } = require('node:child_process');

// Teclas que a mesa pode mandar para a janela da aula (nome → código virtual do Windows).
const KEYS = { Left: 0x25, Up: 0x26, Right: 0x27, Down: 0x28, PageUp: 0x21, PageDown: 0x22, Home: 0x24, End: 0x23, Space: 0x20, Enter: 0x0d, Escape: 0x1b, Backspace: 0x08, F5: 0x74, B: 0x42, W: 0x57 };
// Nome da tecla no navegador (KeyboardEvent.key) → nome acima.
const FROM_BROWSER = { ArrowLeft: 'Left', ArrowUp: 'Up', ArrowRight: 'Right', ArrowDown: 'Down', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', ' ': 'Space', Enter: 'Enter', Escape: 'Escape', Backspace: 'Backspace', F5: 'F5', b: 'B', B: 'B', w: 'W', W: 'W' };

const HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class AndromedaTela {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MOUSEINPUT mi; [FieldOffset(8)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  public static void Init() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  static int Size() { return Marshal.SizeOf(typeof(INPUT)); }
  // Leva a janela para a frente. O Windows só deixa quem recebeu o último toque fazer isso; o Alt solto antes destrava.
  public static bool Focus(IntPtr h) {
    if (h == IntPtr.Zero || !IsWindow(h)) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    if (GetForegroundWindow() == h) return true;
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
    for (int i = 0; i < 20 && GetForegroundWindow() != h; i++) System.Threading.Thread.Sleep(10);
    return GetForegroundWindow() == h;
  }
  public static string Rect(IntPtr h) {
    RECT r; if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return r.L + " " + r.T + " " + r.R + " " + r.B;
  }
  public static IntPtr Front() { return GetForegroundWindow(); }
  public static IntPtr At(int x, int y) { POINT p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
  public static void Key(ushort vk) {
    INPUT[] k = new INPUT[2]; k[0].type = 1; k[0].ki.vk = vk; k[1].type = 1; k[1].ki.vk = vk; k[1].ki.flags = 2;
    if (vk == 0x21 || vk == 0x22 || (vk >= 0x23 && vk <= 0x28)) { k[0].ki.flags |= 1; k[1].ki.flags |= 1; }
    SendInput(2, k, Size());
  }
  public static void Click(int x, int y) {
    POINT old; GetCursorPos(out old); SetCursorPos(x, y);
    INPUT[] m = new INPUT[2]; m[0].type = 0; m[0].mi.flags = 2; m[1].type = 0; m[1].mi.flags = 4;
    SendInput(2, m, Size()); System.Threading.Thread.Sleep(30); SetCursorPos(old.X, old.Y);
  }
  public static void Wheel(int x, int y, int delta) {
    POINT old; GetCursorPos(out old); SetCursorPos(x, y);
    INPUT[] m = new INPUT[1]; m[0].type = 0; m[0].mi.flags = 0x800; m[0].mi.data = unchecked((uint)delta);
    SendInput(1, m, Size()); System.Threading.Thread.Sleep(30); SetCursorPos(old.X, old.Y);
  }
}
'@
[AndromedaTela]::Init()
[Console]::Out.WriteLine('pronto'); [Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine(); if ($line -eq $null) { break }
  $p = $line.Split(' '); $id = $p[0]; $res = 'ok'
  try {
    switch ($p[1]) {
      'ping' { $res = 'ok' }
      'fg' { $res = [string][long][AndromedaTela]::Front() }
      'rect' { $res = [AndromedaTela]::Rect([IntPtr][long]$p[2]) }
      'focus' { $res = if ([AndromedaTela]::Focus([IntPtr][long]$p[2])) { 'ok' } else { 'sem-foco' } }
      'at' { $res = [string][long][AndromedaTela]::At([int]$p[2], [int]$p[3]) }
      'key' { [AndromedaTela]::Key([uint16]$p[2]) }
      'click' { [AndromedaTela]::Click([int]$p[2], [int]$p[3]) }
      'wheel' { [AndromedaTela]::Wheel([int]$p[2], [int]$p[3], [int]$p[4]) }
      default { $res = 'erro comando' }
    }
  } catch { $res = 'erro ' + ($_.Exception.Message -replace '\s+', ' ') }
  [Console]::Out.WriteLine($id + ' ' + $res); [Console]::Out.Flush()
}
`;

// Ponto (u, v) da imagem capturada → pixel real da tela, dentro dos limites [esquerda, topo, direita, base].
function toScreen(rect, u, v) {
  const [l, t, r, b] = rect, cu = Math.min(1, Math.max(0, Number(u))), cv = Math.min(1, Math.max(0, Number(v)));
  if (!(r > l && b > t) || !Number.isFinite(cu) || !Number.isFinite(cv)) return null;
  return [Math.round(l + cu * (r - l - 1)), Math.round(t + cv * (b - t - 1))];
}
// Rodinha do navegador (deltaY, positivo = para baixo) → passos do Windows (120 por dente, positivo = para cima), até 10 dentes.
const wheelDelta = dy => { const d = Number(dy) || 0; return d === 0 ? 0 : -Math.sign(d) * 120 * Math.max(1, Math.min(10, Math.round(Math.abs(d) / 100))); };
const hwndOf = id => { const m = /^window:(\d+):/.exec(String(id || '')); return m ? m[1] : null; };

function createScreenControl({ platform = process.platform, spawnProcess = spawn, shell = 'powershell.exe', timeoutMs = 4000 } = {}) {
  let child = null, ready = null, seq = 0, buffer = '', target = null, own = null, chain = Promise.resolve();
  const waiting = new Map();
  const available = platform === 'win32';

  function start() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      // O script vai inteiro na linha de comando (codificado); a entrada padrão fica só para os comandos da mesa.
      child = spawnProcess(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(HELPER, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const fail = e => { ready = null; child = null; for (const [, w] of waiting) w.reject(e); waiting.clear(); reject(e); };
      child.on('error', fail); child.on('exit', () => fail(Error('a ajudante do controle da tela fechou')));
      child.stdin?.on?.('error', () => { /* a ajudante fechou no meio de um comando: o 'exit' avisa quem espera */ });
      child.stderr?.on('data', () => { /* avisos do PowerShell não interessam aqui */ });
      child.stdout.on('data', d => {
        buffer += d; let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
          if (line === 'pronto') { resolve(); continue; }
          const sp = line.indexOf(' '), id = Number(line.slice(0, sp)), w = waiting.get(id);
          if (w) { waiting.delete(id); clearTimeout(w.timer); w.resolve(line.slice(sp + 1)); }
        }
      });
    });
    ready.catch(() => {});
    return ready;
  }
  function call(...args) {
    return start().then(() => new Promise((resolve, reject) => {
      const id = ++seq, timer = setTimeout(() => { waiting.delete(id); reject(Error('a ajudante do controle da tela não respondeu')); }, timeoutMs);
      waiting.set(id, { resolve, reject, timer }); child.stdin.write(id + ' ' + args.join(' ') + '\n');
    }));
  }

  // Um comando por vez: clique e tecla chegam na ordem em que o professor fez.
  function send(action) { const run = chain.then(() => act(action)); chain = run.catch(() => {}); return run; }
  async function act(action = {}) {
    if (!available) return { ok: false, reason: 'O controle da tela funciona no Andrômeda Live instalado no Windows.' };
    if (!target) return { ok: false, reason: 'Capture a tela ou a janela da aula primeiro.' };
    let rect, hwnd = target.hwnd;
    if (hwnd) { const r = (await call('rect', hwnd)).split(' ').map(Number); if (r.length !== 4 || r.some(n => !Number.isFinite(n))) return { ok: false, reason: 'A janela da aula não foi encontrada (foi fechada?).' }; rect = r; }
    else if (target.bounds) rect = target.bounds;
    else return { ok: false, reason: 'Não foi possível localizar a tela capturada.' };
    const type = action.type;
    let point = null;
    if (type === 'click' || type === 'scroll') { point = toScreen(rect, action.u, action.v); if (!point) return { ok: false, reason: 'Ponto fora da tela capturada.' }; }
    // Monitor inteiro: quem recebe é a janela que está naquele ponto (ou no meio do monitor, para as teclas).
    if (!hwnd) { const at = point || toScreen(rect, .5, .5); hwnd = await call('at', at[0], at[1]); if (!/^\d+$/.test(hwnd) || hwnd === '0') return { ok: false, reason: 'Nenhuma janela naquele ponto da tela.' }; if (own && hwnd === own) return { ok: false, reason: 'Esse ponto é a própria mesa.' }; }
    const before = await call('fg');
    const focus = await call('focus', hwnd);
    if (focus !== 'ok') return { ok: false, reason: 'O Windows não deixou levar o comando para a janela da aula. Clique uma vez nela e tente de novo.' };
    let res;
    if (type === 'key') { const name = FROM_BROWSER[action.key] || action.key, vk = KEYS[name]; if (!vk) res = 'erro tecla'; else res = await call('key', vk); }
    else if (type === 'click') res = await call('click', point[0], point[1]);
    else if (type === 'scroll') res = await call('wheel', point[0], point[1], wheelDelta(action.dy));
    else res = 'erro comando';
    // O foco volta para quem estava na frente (a mesa, quase sempre); se era a própria janela da aula, fica nela.
    const back = /^\d+$/.test(before) && before !== '0' && before !== hwnd ? before : null;
    if (back) await call('focus', back).catch(() => {});
    return res === 'ok' ? { ok: true } : { ok: false, reason: 'O comando não chegou à janela (' + res + ').' };
  }

  return {
    available,
    // src: a fonte que o main.cjs entregou à mesa ({id, name, display_id}); bounds: limites do monitor em pixels reais.
    setTarget(src, bounds) { target = src ? { id: src.id, name: src.name || '', hwnd: hwndOf(src.id), bounds: bounds || null, kind: String(src.id).startsWith('window:') ? 'janela' : 'monitor' } : null; if (target && available) start(); },
    setOwnWindow(hwnd) { own = hwnd ? String(hwnd) : null; },
    status: () => ({ available, target: target ? { name: target.name, kind: target.kind } : null }),
    send,
    // Conferência (CI no Windows): a ajudante compila e responde, sem mexer em nada da tela.
    async probe() { const ping = await call('ping'), fg = await call('fg'), rect = /^\d+$/.test(fg) && fg !== '0' ? await call('rect', fg) : ''; return { ping, fg, rect }; },
    close() { try { child?.stdin.end(); child?.kill(); } catch { /* já fechada */ } child = null; ready = null; },
  };
}

module.exports = { createScreenControl, toScreen, hwndOf, wheelDelta, KEYS, FROM_BROWSER, HELPER };
