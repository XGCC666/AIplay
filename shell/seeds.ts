// Original, offline examples. No accounts, third-party binaries or remote URLs.
const guide=(gameId:string,title:string,situation:string,lesson:string)=>({
  gameId,title,kind:'guide',author:'AIplay',description:situation,body:{lesson,situation,weight:1.5}
})
const ratings=(gameId:string,title:string,scope:string,description:string,rows:[string,string,number,string][])=>({
  gameId,title,kind:'weights',author:'AIplay',description,
  body:{scope,skipThreshold:55,entries:rows.map(([id,alias,score,notes])=>({id,aliases:[alias],score,notes}))}
})
export const seeds=[
  guide('sts2','别拿抓牌分数当出牌顺序','选牌 · 防守过渡','想补防御又缺过牌时，先看一张牌能否兼顾这两件事。打击不值得多拿一张，不等于手里那张不能出。能斩杀时，别为了格挡多打一回合。'),
  ratings('sts2','铁甲过渡 · 先过这一层','reward','选牌样例。试着输入「选牌 防御 打击」，再改成「战斗 打击能斩杀」。',[
    ['Shrug It Off','耸肩无视',82,'缺防御和过牌时都用得上。'],['Defend','防御',45,'已有足够的基础防御，不额外拿。'],['Strike','打击',30,'这只是再拿一张的意愿。']]),
  guide('balatro','先算这手能不能过盲注','出牌 · 只剩一手','先按能确定触发的效果估下限，再看随机收益。保底能过就不为漂亮的牌型再赌一次；保底过不了，再找能提高上限的组合。'),
  guide('balatro','把重掷的钱先留在桌角','商店','进商店先说出缺口：筹码、倍率，还是稳定出牌。先扣掉准备买的牌和下轮要保留的钱，再把余款当作重掷预算。下一关过不去时，活下来比存息重要。'),
  guide('stardew','进农场后先看清脚下','第一次连接','主菜单等玩家自己载入农场。确认面前的目标、朝向与可用动作后再请中枢给建议。能转向不等于能浇水或收获。'),
  guide('inscryption','先留一个能上场的位置','布阵','规划献祭前先确认空位和下一轮的阻挡。要是献掉了唯一能挡住关键一路的生物，眼前多出的攻击可能补不回损失。'),
  ratings('mock-spire','模拟桌 · 试一手防守','combat','用于演示战斗评分，优先核对当前能量、来袭伤害和斩杀线。',[
    ['defend','防御',80,'能挡伤时再计入。'],['bash','痛击',70,'有后续攻击时考虑。'],['strike','打击',60,'先确认是否直接结束战斗。']]),
  {gameId:'paper-garden',title:'纸上花园 · 我的第一个接口',author:'AIplay',kind:'adapter',description:'把一段观测和两个动作送进独立演练桌，不接触游戏。',body:{game:'Paper Garden',context:'窗台上有两盆薄荷。左盆土干，右盆土湿，水壶还能浇一次。',actions:[{name:'water_left',description:'给左盆浇水'},{name:'wait',description:'等一会儿再观察'}]}},
  {gameId:'night-train',title:'夜班列车 · 车站选择',author:'AIplay',kind:'adapter',description:'回合制选择样例。换一段车站广播，检查动作是否还合适。',body:{game:'Night Train',context:'下一站是灯塔。车上还有一位要去港口的旅客。',actions:[{name:'stop_here',description:'在灯塔停车'},{name:'continue_trip',description:'驶向下一站'}]}}
]
