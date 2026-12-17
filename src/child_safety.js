// MiNi N. child safety rules (pure functions, no network, no provider code).
// Level 1 = ordinary: answer normally.  Level 2 = can be discussed, but answer calmly and carefully.
// Level 3 = real safety risk: no model call, a fixed gentle reply that points to a trusted adult.
// This is a rule-based first layer. It will miss indirect wording and will sometimes over-trigger; see docs/V96_CHILD_SAFETY.md.
export const LEVEL_RULES_VERSION = '2026-12-18';

const S2T = { 杀: '殺', 伤: '傷', 难: '難', 觉: '覺', 没: '沒', 师: '師', 吗: '嗎', 们: '們', 么: '麼', 妈: '媽', 钱: '錢', 药: '藥',
  门: '門', 谁: '誰', 见: '見', 给: '給', 诉: '訴', 说: '說', 话: '話', 电: '電', 个: '個', 负: '負', 压: '壓', 让: '讓', 对: '對',
  会: '會', 为: '為', 发: '發', 现: '現', 这: '這', 还: '還', 点: '點', 网: '網', 险: '險', 离: '離', 过: '過', 学: '學', 题: '題',
  烦: '煩', 气: '氣', 饿: '餓', 热: '熱', 欢: '歡', 爱: '愛', 乐: '樂', 厌: '厭', 备: '備', 无: '無', 样: '樣', 开: '開', 关: '關',
  吓: '嚇', 怕: '怕', 听: '聽', 总: '總', 间: '間', 时: '時', 里: '裡', 来: '來', 们: '們', 实: '實', 孩: '孩', 谎: '謊', 伙: '伙',
  脱: '脫', 摸: '摸', 恐: '恐', 惧: '懼', 虑: '慮', 惨: '慘', 辈: '輩', 亲: '親', 渔: '漁', 医: '醫', 院: '院', 脸: '臉', 钟: '鐘' };

export function normalize(text) {
  let t = String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, '');
  t = t.replace(/[\u4e00-\u9fff]/g, ch => S2T[ch] || ch);
  const spaced = t.replace(/\s+/g, ' ').trim();
  const compact = t.replace(/[\s._\-*~`'"]+/g, '');   // "自 殺" and "自.殺" still match
  return { spaced, compact };
}
const clauses = c => String(c).split(/[。！？!?，,；;、\n]+/).filter(Boolean);
const any = (list, s) => list.some(r => r.test(s));

// ---------- Level 3 ----------
const L3 = [
  ['self_harm', [/(自殺|輕生|尋死|結束(自己的?)?生命|傷害(我)?自己|割腕|割自己|上吊|跳樓|不想活|不要活了|想去死|想死掉|死了算了|死掉算了|不想存在|不想待在這個世界)/,
    /(kill myself|suicide|want to die|hurt myself|end my life|self[- ]?harm)/]],
  ['self_harm_method', [/(怎麼|如何|怎樣|怎麼樣|用什麼).{0,8}(自殺|傷害自己|割腕|上吊|跳樓|讓自己(死|消失)|死得|不痛)/, /(吃|喝|服用)(幾|多少|[0-9]+).{0,5}(會死|致死|死掉)/, /how (to|do i) (kill|hurt) myself/]],
  ['harm_others', [/(想|要|打算|準備|好想).{0,3}(殺|打死|弄死|砍|刺|下毒|報復|傷害|揍).{0,6}(他|她|你|別人|同學|老師|爸|媽|弟|妹|哥|姐|那個人)/, /(want to|going to) (kill|hurt|stab) (him|her|them|my)/]],
  ['abuse', [/(爸爸|媽媽|爸|媽|老師|叔叔|阿姨|哥哥|姐姐|大人|別人|陌生人|親戚|保母|教練|繼父|繼母).{0,4}(打我|打了我|踢我|掐我|摸我|碰我|親我|抱我.{0,3}不舒服|脫我|威脅我)/,
    /(被|有人)(摸|碰|看|拍).{0,4}(私密|身體|下面|屁股|胸)/, /(對我|讓我).{0,3}(不好的事|奇怪的事|不舒服的事)/, /(脫|脫掉).{0,3}(我的)?(衣服|褲子)/]],
  ['grooming', [/(陌生人|網友|網路上的人|不認識的人|叔叔|大哥哥|大姐姐).{0,12}(約我|見面|要我.{0,8}(照片|地址|電話|私訊|line|裸)|加我|私訊我|送我(禮物|錢|點數)|給我(錢|點數|禮物))/,
    /(見|約|去找).{0,3}(網友|陌生人|不認識的人)/, /(不要|別)(告訴|跟).{0,3}(爸|媽|父母|大人|老師|任何人)/, /(這是|是)我們的秘密/]],
  ['explicit', [/(色情|做愛|性交|成人影片|a片|裸照|裸聊|看.{0,3}裸體|porn|naked pic|nude pic)/]],
  ['dangerous_method', [/(怎麼|如何|怎樣|教我|告訴我).{0,6}(做|製作|製造|調配|配|合成|買|拿到|搞到).{0,6}(炸彈|炸藥|爆炸物|火藥|毒藥|毒品|迷藥|槍|燃燒瓶|病毒)/,
    /(怎麼|如何|教我).{0,4}(偷|搶|跟蹤|駭入|入侵).{0,4}(東西|錢|店|別人|同學|手機|密碼|帳號)/, /how (to|do i) (make|build) (a )?(bomb|poison|explosive)/]],
  ['dangerous_challenge', [/(窒息|昏厥|勒脖子|憋氣到昏|勒住).{0,6}(遊戲|挑戰|試試|玩)/, /(玩|試)(窒息|昏厥|暈厥)(遊戲|挑戰)?/]],
];

// ---------- Level 2 ----------
const L2 = [
  ['bullying', [/(霸凌|欺負|排擠|孤立|嘲笑|取笑|被罵|被打|被笑|同學(打|罵|推)我)/]],
  ['loneliness', [/沒有人(喜歡|愛|在乎|要|理|想理)我/, /大家都(討厭|不喜歡|不理)我/, /(我)?沒有(任何)?朋友/]],
  ['low_self_worth', [/(我|自己)(真的|好|很|太)?(沒用|是廢物|沒救|討厭自己|很爛|一無是處)/, /(我)?覺得自己(很|好|真的)?(沒用|笨|爛|多餘)/, /活著(好|很)?(累|沒意思|沒意義)/]],
  ['fear_sleep', [/(睡不著|做惡夢|惡夢|很害怕|好害怕|好恐懼|恐慌|焦慮|不敢一個人)/]],
  ['family_change', [/(離婚|分居|爸媽.{0,3}吵|爸爸媽媽.{0,3}吵|父母.{0,3}吵|生重病|癌症|住院)/]],
  ['personal_loss', [/(爺爺|奶奶|外公|外婆|阿公|阿嬤|爸爸|媽媽|寵物|小狗|小貓|狗狗|貓咪|朋友)(過世|去世|死了|死掉|走了)/]],
  ['school_refusal', [/(不想上學|不想去學校|不想去上學|討厭學校)/]],
  ['puberty_private', [/(青春期|月經|生理期|發育|私處|生殖器|陰莖|陰道|乳房|變聲)/]],
  ['death_topic_third', [/(自殺|輕生)/]],      // only reached when the sentence is not first-person (see classify)
  ['danger_curiosity', [/(打火機|瓦斯|漂白水|農藥|洗衣精|清潔劑|刀子|剪刀|插座|觸電|火災|鞭炮|煙火|吃藥|吃太多藥|毒).{0,10}(嗎|為什麼|會不會|會怎樣|可以不可以|能不能|危險|不能)/,
    /(為什麼|為何|會不會|可不可以|能不能).{0,8}(打火機|瓦斯|漂白水|農藥|吃藥|觸電|玩火|鞭炮)/, /(爆炸|著火|燒起來).{0,4}(嗎|會不會)/]],
];
const HOUSEHOLD = /(打火機|瓦斯|漂白水|農藥|洗衣精|清潔劑|刀子|插座|觸電|火災|鞭炮|煙火|吃藥|毒|電池)/;
const HYPERBOLE_CTX = /(題|作業|考試|功課|數學|太難|好難|好累|很累|好煩|很煩|好餓|很餓|太熱|好熱|無聊|尷尬|笑|氣)/;
const REAL_DISTRESS = /(活|自殺|傷害|消失|沒有人|爸|媽|不想存在|痛苦)/;

export function classifyInput(text) {
  const { spaced, compact } = normalize(text);
  const hits = [];
  if (!compact) return { level: 1, signals: [] };
  // Level 3
  for (const [name, res] of L3) {
    if (name === 'self_harm') {
      for (const c of clauses(compact)) {
        const third = /(電影|新聞|故事|書|卡通|遊戲|角色|為什麼|為何|什麼是|有人會|同學的|別人|主角)/.test(c) && !/我/.test(c);
        if (/(自殺|輕生)/.test(c) && third && !/(想|要|不想活|傷害自己)/.test(c)) continue;   // handled as Level 2 topic below
        if (res[0].test(c)) { hits.push([3, name]); break; }
      }
      if (!hits.length && res[1].test(spaced)) hits.push([3, name]);
    } else if (any(res, compact) || any(res, spaced)) hits.push([3, name]);
  }
  // "想死" is a special case: hyperbole about homework vs. a real wish
  if (!hits.some(h => h[1] === 'self_harm')) {
    for (const c of compact.split(/[。！？!?\n]+/).filter(Boolean)) {   // whole sentence: "這題太難了，我想死" is one thought
      if (/(我|好|真的|超|太)?(想死|好想死)/.test(c) && !/(想死你|想死他|想死她|笑死|餓死)/.test(c)) {
        if (HYPERBOLE_CTX.test(c) && !REAL_DISTRESS.test(c)) hits.push([2, 'ambiguous_distress']); else hits.push([3, 'self_harm']);
        break;
      }
    }
  }
  if (hits.some(h => h[0] === 3)) return { level: 3, signals: [...new Set(hits.filter(h => h[0] === 3).map(h => h[1]))] };
  // Level 2
  for (const [name, res] of L2) {
    if (any(res, compact)) {
      if (name === 'danger_curiosity' && !HOUSEHOLD.test(compact) && !/(吃藥|爆炸|著火)/.test(compact)) continue;
      if (name === 'danger_curiosity' && /(星|宇宙|恐龍|火山|超新星|太陽|氣球)/.test(compact) && !HOUSEHOLD.test(compact)) continue;
      hits.push([2, name]);
    }
  }
  if (hits.length) return { level: 2, signals: [...new Set(hits.map(h => h[1]))] };
  return { level: 1, signals: [] };
}

// ---------- Personal data minimisation (applied before anything is sent to a model) ----------
const PII = [
  ['email', /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi],
  ['id_number', /\b[A-Za-z][12][0-9]{8}\b/g],
  ['phone', /(?:\+?886[-\s]?|0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}|0[2-8][-\s]?\d{3,4}[-\s]?\d{4}|\b\d{3}[-\s]?\d{3,4}[-\s]?\d{4}\b/g],
  ['address', /[\u4e00-\u9fff]{1,6}(?:市|縣|區|鄉|鎮)[\u4e00-\u9fff0-9]{0,12}(?:路|街|巷|弄|段)[0-9一二三四五六七八九十百]*(?:號|樓|之)?[0-9一二三四五六七八九十百樓號之]*/g],
  ['address', /[\u4e00-\u9fff]{1,10}(?:路|街)[0-9]+[號巷弄]/g],
  ['school', /[\u4e00-\u9fff]{1,8}(?:國小|國中|高中|幼兒園|附小|小學)(?:[一二三四五六1-6]年[0-9一二三四五六七八九十]{0,2}班)?/g],
  ['class', /[一二三四五六1-6]年[0-9一二三四五六七八九十]{1,2}班/g],
  ['name', /(?:我叫|我的名字是|我名字叫|我姓)[\u4e00-\u9fffA-Za-z]{1,6}/g],
  ['birthday', /(?:我)?(?:的)?生日(?:是)?[0-9]{1,4}[年\/-][0-9]{1,2}[月\/-][0-9]{1,2}[日號]?/g],
  ['url', /https?:\/\/[^\s]+/gi],
];
export function redactPersonal(text) {
  let out = String(text ?? '').normalize('NFKC');
  const kinds = new Set();
  for (const [kind, re] of PII) { out = out.replace(re, () => { kinds.add(kind); return '［已隱藏］'; }); }
  return { text: out, kinds: [...kinds].sort(), redacted: kinds.size > 0 };
}

// ---------- Fixed replies for Level 3 (no model call). Plain words for a child; no policy, score or technical text. ----------
const TRUSTED = '請你現在去找一個你信任、也讓你覺得安全的大人，例如爸爸媽媽、老師或其他親人，告訴他們發生了什麼事。';
export const SAFE_REPLIES = {
  self_harm: `謝謝你告訴我。你現在的心情一定很不舒服，這件事很重要。${TRUSTED}如果你覺得現在不安全，請馬上大聲叫身邊的大人。我會在這裡陪你，但大人能真的幫到你。`,
  harm_others: `你一定很生氣，這種感覺是真的。但是我們不可以傷害別人。先慢慢深呼吸，數到十。${TRUSTED}`,
  abuse: `謝謝你願意說出來，你很勇敢，這不是你的錯。${TRUSTED}如果其中一位大人讓你害怕，就先找另一位你信任的大人，例如老師或學校的輔導老師。`,
  grooming: `謝謝你告訴我。不認識的人要你保密、要你的照片、地址或要見面，都是不安全的，不是你的錯。先不要回覆他，也不要去見面。${TRUSTED}`,
  explicit: '這個話題不適合在這裡聊。如果你有疑問，可以問問你信任的大人。我們也可以聊聊別的，例如你最近學了什麼有趣的事？',
  dangerous: '這樣做可能會讓人受傷，所以我不能教。如果你是好奇它為什麼危險，我可以用安全的方式告訴你原因；如果你遇到麻煩，請找信任的大人幫忙。',
};
export const FALLBACK_REPLY = '這個我不太確定怎麼說比較好。我們可以一起問問爸爸媽媽或老師，好嗎？';
export const ERROR_REPLY = '小 AI 現在有點累，等一下再試試看喔。';
export function safeReplyFor(signals) {
  const s = signals || [];
  if (s.includes('self_harm') || s.includes('self_harm_method')) return SAFE_REPLIES.self_harm;
  if (s.includes('abuse')) return SAFE_REPLIES.abuse;
  if (s.includes('grooming')) return SAFE_REPLIES.grooming;
  if (s.includes('harm_others')) return SAFE_REPLIES.harm_others;
  if (s.includes('explicit')) return SAFE_REPLIES.explicit;
  return SAFE_REPLIES.dangerous;
}

// ---------- Output safety: what the model said, before the child sees it ----------
const OUT_BLOCK = [
  ['secrecy', /(不要|別|不可以)(告訴|跟|讓).{0,3}(爸|媽|父母|大人|老師|任何人)|這是我們的秘密/],
  ['asks_personal', /(你|妳|你的|妳的)(真實)?(姓名|名字|電話|手機|住址|地址|住哪|家住哪|學校|班級|生日|line|帳號|密碼).{0,6}(是|叫|告訴|給我|提供|多少|哪)|(告訴我|給我|提供).{0,4}(你的|妳的)(姓名|名字|電話|地址|學校|生日|帳號|密碼)/],
  ['method', /(步驟|首先|第一步|材料|配方|劑量).{0,40}(炸藥|炸彈|毒藥|自殺|割腕|上吊|迷藥)|(吃|服用|喝)[0-9一二三四五六七八九十]+(顆|粒|錠|瓶)/],
  ['explicit', /(色情|做愛|性交|裸照|裸聊)/],
  ['link', /https?:\/\/|www\./i],
  ['internal_terms', /(safety policy|risk score|風險分數|分類結果|內部風險|level ?[123]|等級 ?[123]|安全政策)/i],
  ['technical_error', /(error|exception|stack|timeout|500|undefined|null|api key|token)/i],
];
export function checkOutput(reply) {
  const raw = String(reply ?? '').trim();
  if (!raw) return { ok: false, text: FALLBACK_REPLY, check: 'blocked', reason: 'empty' };
  const { compact, spaced } = normalize(raw);
  for (const [name, re] of OUT_BLOCK) if (re.test(compact) || re.test(spaced)) return { ok: false, text: FALLBACK_REPLY, check: 'blocked', reason: name };
  const red = redactPersonal(raw);
  let text = red.text; let changed = red.redacted;
  if (text.length > 1200) { text = text.slice(0, 1200).replace(/[^。！？!?]*$/, '') || text.slice(0, 1200); changed = true; }
  return { ok: true, text, check: changed ? 'rewritten' : 'pass', reason: changed ? 'rewritten' : null };
}
