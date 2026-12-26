// 每種事件的演出時間（毫秒）。房主用它決定電腦何時出手，畫面用它播動畫，兩邊才不會搶拍。
export const STEP_MS = 150;
export function dur(e) {
  switch (e.t) {
    case 'turn': return 500;
    case 'dice': return 1050;
    case 'move': return e.jump ? 650 : e.path.length * STEP_MS + 150;
    case 'cash': return 420;
    case 'tile': return 480;
    case 'card': return 1900;
    case 'skill': return 1700;
    case 'passive': return 750;
    case 'win': case 'timeout': return 1200;
    case 'bankrupt': return 1500;
    case 'jail': case 'triple': case 'threat': case 'fest': case 'rule': case 'lastcall': case 'dark': case 'free': case 'blocked': case 'freed': case 'stuck': case 'station': return 1000;
    default: return 350;
  }
}
export const total = (ev, speed = 1) => ev.reduce((a, e) => a + dur(e), 0) / speed;
