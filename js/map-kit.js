// 寫地圖資料用的小工具。八種特殊規則的效果在 engine.js，這裡管文字：同一種規則在各地有不同的說法。
// t 是主角（夜市、颶風、金礦），v 是動作；market、bloom、gold、storm 的 t 會印在格子上，最多 3 個字。
const TEXT = {
  market: [3, t => `每 3 回合，${t}會移到一座有主人的城市，過路費 ×2。`],
  bloom: [1, t => `${t}每回合往下一個色組移動，${t}所在的城市過路費 ×1.5。`],
  surge: [4, t => `每 4 回合${t}上漲一次，所有地價與過路費 +15%。`],
  gold: [3, (t, v) => `每 3 回合，一格地產${v}${t}，第一個停在那裡的人領 1,500 萬。`],
  oil: [3, (t, v) => `每 3 回合，一座有主人的城市${v}，地主立刻領兩倍地價。`],
  stock: [4, t => `每 4 回合${t}變動一次，經過起點領的錢會變成 0.5 到 2.5 倍。`],
  storm: [4, t => `每 4 回合預告${t}路徑，下一回合那一排的房屋各少一層，地標不受影響。`],
  wave: [3, (t, v) => `每 3 回合${t}，把大家往前${v} 1 到 3 格，受困的人不動。被${v}過去不算停留，經過起點照樣領錢。`],
};
export const rule = (id, name, t, v = '') => ({ id, every: TEXT[id][0], name, t, v, desc: TEXT[id][1](t, v) });

export const quake = (t, d) => [t, d + '選一座對手的城市，拆掉一層。'];
export const upgrade = (t, d = '') => [t, d + '選一座自己的城市，免費加蓋一層。'];
// 一州的七張在地機會卡：中獎、罰款、生日、修繕、拆樓、補體力、免費加蓋
export const deck = (gift, fine, birthday, repair, down, energy, up) => ({
  gift, fine, birthday: [birthday, '壽星最大，每人包禮金給你。'], repair: [repair[0], repair[1] + '，每一層都要修。'],
  quake: quake(...down), energy: [energy[0], energy[1] + '，精神都來了。'], upgrade: upgrade(up),
});
