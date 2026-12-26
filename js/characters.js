// 角色與技能。被動自動觸發，主動要花體力，在擲骰前使用，每回合一次。
// target：none | ownCity | oppCity | opp | total
// v 是引擎實際使用的數值，改了要一起改說明文字（測試會核對）。
export const CHARS = [
  { id: 'granny', name: '殺價阿嬤', color: '#b57edc',
    passive: { name: '再便宜一點', v: 0.95, desc: '買地、蓋房都打 95 折。' },
    active: { name: '算我便宜', cost: 5, v: 4, target: 'none', desc: '下一次過路費只付四分之一。' } },
  { id: 'builder', name: '工頭阿土', color: '#f2a33a',
    passive: { name: '順手加蓋', v: 0.35, desc: '買地或蓋房時，35% 機率免費多蓋一層。' },
    active: { name: '連夜趕工', cost: 5, target: 'ownCity', desc: '選一座自己的城市，立刻免費加蓋一層。' } },
  { id: 'conductor', name: '準點車掌', color: '#3b7dd8',
    passive: { name: '手感精準', v: 0.5, desc: '骰子控制成功率 50%（其他人 35%）。' },
    active: { name: '加開列車', cost: 5, target: 'total', desc: '指定下一次擲骰的點數（2 到 12）。' } },
  { id: 'thief', name: '妙手小飛', color: '#4a4f63',
    passive: { name: '借過借過', v: 0.08, max: 500, desc: '經過或停在對手身上時，摸走對方 8% 現金，最多 500 萬。' },
    active: { name: '偷拆招牌', cost: 5, target: 'oppCity', desc: '拆掉對手一座城市的一層房屋（地標除外）。' } },
  { id: 'idol', name: '人氣偶像', color: '#ef6fa3',
    passive: { name: '粉絲應援', v: 1, desc: '每次收過路費都收到雙倍，差額由粉絲買單。' },
    active: { name: '巡迴開唱', cost: 3, target: 'ownCity', desc: '把慶典搬到自己的一座城市，過路費變 2 到 4 倍，辦過越多次越高。' } },
  { id: 'hacker', name: '駭客零號', color: '#35b58b',
    passive: { name: '防火牆', v: 0.6, desc: '不用繳稅；60% 機率擋下針對自己的技能與攻擊卡。' },
    active: { name: '全城停電', cost: 3, v: 5, target: 'oppCity', desc: '讓對手一座城市停電 5 回合，收不到過路費。' } },
  { id: 'banker', name: '併購總監', color: '#c4a13a',
    passive: { name: '績效獎金', v: 1.2, desc: '經過起點的薪水多 20%。' },
    active: { name: '強制收購', cost: 6, v: 1.5, target: 'oppCity', desc: '不管人在哪，用市價 1.5 倍買下對手一座城市（地標除外）。' } },
  { id: 'taoist', name: '道長小九', color: '#e2574c',
    passive: { name: '遁地術', v: 0.3, desc: '踩到對手地盤時，30% 機率免付過路費。' },
    active: { name: '請君入甕', cost: 5, v: 1, target: 'opp', desc: '把一名對手送去受困格，停留一回合。' } },
];
export const CHAR = Object.fromEntries(CHARS.map(c => [c.id, c]));
