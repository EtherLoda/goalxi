/**
 * Structured Chinese Player Name Database (CN)
 *
 * Every surname and given-name character carries an explicit, verified Pinyin
 * reading so romanized names (`latinName`) never suffer from polyphonic
 * misreadings (e.g. 解 Xie, 单 Shan, 仇 Qiu, 曾 Zeng, 任 Ren, 查 Zha).
 *
 * Design goals:
 * - Realistic population-weighted surnames (T1 top-20 ~48%, T2 common ~38%,
 *   T3 less-common ~13%, T4 compound surnames ~1%).
 * - Authentic male football player given names: ~25% single-character names,
 *   ~75% two-character names (compound surnames lean 90% two-character).
 * - Two-character names compose a curated lead-character pool with a curated
 *   tail-character pool rather than arbitrary character pairs, with guardrails
 *   against reduplication, homophone repetition, surname echoes, and awkward
 *   homophone combinations.
 */

export interface ChineseNameEntry {
  readonly zh: string;
  readonly py: string;
}

export interface WeightedChinesePool {
  readonly weight: number;
  readonly entries: readonly ChineseNameEntry[];
}

export interface GeneratedChineseName {
  /** Full Chinese name, e.g. "张伟豪" or "武磊" or "欧阳致远". */
  fullName: string;
  /** Romanized Pinyin name, e.g. "Zhang Weihao", "Wu Lei", "Ouyang Zhiyuan". */
  latinName: string;
  /** Chinese given name (1 or 2 chars), e.g. "伟豪" or "磊". */
  firstName: string;
  /** Chinese surname (1 or 2 chars), e.g. "张" or "欧阳". */
  lastName: string;
  /** Romanized given name, e.g. "Weihao" or "Lei". */
  firstNameLatin: string;
  /** Romanized surname, e.g. "Zhang" or "Ouyang". */
  lastNameLatin: string;
}

/**
 * 145 real Chinese surnames grouped into 4 frequency-weighted tiers.
 * Pinyin follows GB/T 28039-2011 / CFA / FIFA romanization conventions.
 */
export const CN_SURNAME_TIERS: readonly WeightedChinesePool[] = [
  // Tier 1: Top 20 Chinese surnames (~48% probability)
  {
    weight: 48,
    entries: [
      { zh: '王', py: 'Wang' },
      { zh: '李', py: 'Li' },
      { zh: '张', py: 'Zhang' },
      { zh: '刘', py: 'Liu' },
      { zh: '陈', py: 'Chen' },
      { zh: '杨', py: 'Yang' },
      { zh: '黄', py: 'Huang' },
      { zh: '赵', py: 'Zhao' },
      { zh: '周', py: 'Zhou' },
      { zh: '吴', py: 'Wu' },
      { zh: '徐', py: 'Xu' },
      { zh: '孙', py: 'Sun' },
      { zh: '马', py: 'Ma' },
      { zh: '朱', py: 'Zhu' },
      { zh: '胡', py: 'Hu' },
      { zh: '郭', py: 'Guo' },
      { zh: '何', py: 'He' },
      { zh: '高', py: 'Gao' },
      { zh: '林', py: 'Lin' },
      { zh: '罗', py: 'Luo' },
    ],
  },
  // Tier 2: Common surnames #21-#80 (~38% probability)
  {
    weight: 38,
    entries: [
      { zh: '郑', py: 'Zheng' },
      { zh: '梁', py: 'Liang' },
      { zh: '谢', py: 'Xie' },
      { zh: '宋', py: 'Song' },
      { zh: '唐', py: 'Tang' },
      { zh: '许', py: 'Xu' },
      { zh: '韩', py: 'Han' },
      { zh: '冯', py: 'Feng' },
      { zh: '邓', py: 'Deng' },
      { zh: '曹', py: 'Cao' },
      { zh: '彭', py: 'Peng' },
      { zh: '曾', py: 'Zeng' },
      { zh: '肖', py: 'Xiao' },
      { zh: '田', py: 'Tian' },
      { zh: '董', py: 'Dong' },
      { zh: '袁', py: 'Yuan' },
      { zh: '潘', py: 'Pan' },
      { zh: '于', py: 'Yu' },
      { zh: '蒋', py: 'Jiang' },
      { zh: '蔡', py: 'Cai' },
      { zh: '余', py: 'Yu' },
      { zh: '杜', py: 'Du' },
      { zh: '叶', py: 'Ye' },
      { zh: '程', py: 'Cheng' },
      { zh: '苏', py: 'Su' },
      { zh: '魏', py: 'Wei' },
      { zh: '吕', py: 'Lyu' },
      { zh: '丁', py: 'Ding' },
      { zh: '任', py: 'Ren' },
      { zh: '沈', py: 'Shen' },
      { zh: '姚', py: 'Yao' },
      { zh: '卢', py: 'Lu' },
      { zh: '姜', py: 'Jiang' },
      { zh: '崔', py: 'Cui' },
      { zh: '钟', py: 'Zhong' },
      { zh: '谭', py: 'Tan' },
      { zh: '陆', py: 'Lu' },
      { zh: '汪', py: 'Wang' },
      { zh: '范', py: 'Fan' },
      { zh: '金', py: 'Jin' },
      { zh: '石', py: 'Shi' },
      { zh: '廖', py: 'Liao' },
      { zh: '贾', py: 'Jia' },
      { zh: '夏', py: 'Xia' },
      { zh: '韦', py: 'Wei' },
      { zh: '傅', py: 'Fu' },
      { zh: '方', py: 'Fang' },
      { zh: '白', py: 'Bai' },
      { zh: '邹', py: 'Zou' },
      { zh: '孟', py: 'Meng' },
      { zh: '熊', py: 'Xiong' },
      { zh: '秦', py: 'Qin' },
      { zh: '邱', py: 'Qiu' },
      { zh: '江', py: 'Jiang' },
      { zh: '尹', py: 'Yin' },
      { zh: '薛', py: 'Xue' },
      { zh: '闫', py: 'Yan' },
      { zh: '段', py: 'Duan' },
      { zh: '雷', py: 'Lei' },
      { zh: '侯', py: 'Hou' },
    ],
  },
  // Tier 3: Authentic less-common surnames (~13% probability)
  {
    weight: 13,
    entries: [
      { zh: '龙', py: 'Long' },
      { zh: '史', py: 'Shi' },
      { zh: '陶', py: 'Tao' },
      { zh: '黎', py: 'Li' },
      { zh: '贺', py: 'He' },
      { zh: '顾', py: 'Gu' },
      { zh: '毛', py: 'Mao' },
      { zh: '郝', py: 'Hao' },
      { zh: '龚', py: 'Gong' },
      { zh: '邵', py: 'Shao' },
      { zh: '万', py: 'Wan' },
      { zh: '钱', py: 'Qian' },
      { zh: '严', py: 'Yan' },
      { zh: '覃', py: 'Qin' },
      { zh: '武', py: 'Wu' },
      { zh: '戴', py: 'Dai' },
      { zh: '莫', py: 'Mo' },
      { zh: '孔', py: 'Kong' },
      { zh: '向', py: 'Xiang' },
      { zh: '汤', py: 'Tang' },
      { zh: '康', py: 'Kang' },
      { zh: '常', py: 'Chang' },
      { zh: '伍', py: 'Wu' },
      { zh: '温', py: 'Wen' },
      { zh: '庄', py: 'Zhuang' },
      { zh: '聂', py: 'Nie' },
      { zh: '章', py: 'Zhang' },
      { zh: '鲁', py: 'Lu' },
      { zh: '岳', py: 'Yue' },
      { zh: '齐', py: 'Qi' },
      { zh: '兰', py: 'Lan' },
      { zh: '殷', py: 'Yin' },
      { zh: '施', py: 'Shi' },
      { zh: '邢', py: 'Xing' },
      { zh: '裴', py: 'Pei' },
      { zh: '屈', py: 'Qu' },
      { zh: '滕', py: 'Teng' },
      { zh: '穆', py: 'Mu' },
      { zh: '解', py: 'Xie' },
      { zh: '单', py: 'Shan' },
      { zh: '仇', py: 'Qiu' },
      { zh: '查', py: 'Zha' },
      { zh: '葛', py: 'Ge' },
      { zh: '毕', py: 'Bi' },
      { zh: '庞', py: 'Pang' },
      { zh: '樊', py: 'Fan' },
      { zh: '左', py: 'Zuo' },
      { zh: '涂', py: 'Tu' },
      { zh: '焦', py: 'Jiao' },
      { zh: '柳', py: 'Liu' },
      { zh: '戚', py: 'Qi' },
      { zh: '谷', py: 'Gu' },
      { zh: '祁', py: 'Qi' },
      { zh: '盛', py: 'Sheng' },
      { zh: '童', py: 'Tong' },
      { zh: '舒', py: 'Shu' },
      { zh: '项', py: 'Xiang' },
      { zh: '祝', py: 'Zhu' },
      { zh: '季', py: 'Ji' },
      { zh: '耿', py: 'Geng' },
      { zh: '梅', py: 'Mei' },
      { zh: '辛', py: 'Xin' },
      { zh: '管', py: 'Guan' },
      { zh: '路', py: 'Lu' },
      { zh: '游', py: 'You' },
      { zh: '乔', py: 'Qiao' },
      { zh: '赖', py: 'Lai' },
      { zh: '安', py: 'An' },
      { zh: '倪', py: 'Ni' },
      { zh: '申', py: 'Shen' },
      { zh: '费', py: 'Fei' },
      { zh: '纪', py: 'Ji' },
      { zh: '阮', py: 'Ruan' },
      { zh: '席', py: 'Xi' },
      { zh: '鲍', py: 'Bao' },
      { zh: '詹', py: 'Zhan' },
      { zh: '颜', py: 'Yan' },
      { zh: '柯', py: 'Ke' },
      { zh: '骆', py: 'Luo' },
      { zh: '闵', py: 'Min' },
      { zh: '俞', py: 'Yu' },
      { zh: '易', py: 'Yi' },
      { zh: '柏', py: 'Bai' },
      { zh: '臧', py: 'Zang' },
      { zh: '霍', py: 'Huo' },
      { zh: '宁', py: 'Ning' },
      { zh: '缪', py: 'Miao' },
      { zh: '房', py: 'Fang' },
      { zh: '符', py: 'Fu' },
      { zh: '褚', py: 'Chu' },
      { zh: '靳', py: 'Jin' },
    ],
  },
  // Tier 4: Compound surnames (~1% probability — memorable without flooding)
  {
    weight: 1,
    entries: [
      { zh: '欧阳', py: 'Ouyang' },
      { zh: '上官', py: 'Shangguan' },
      { zh: '司徒', py: 'Situ' },
      { zh: '诸葛', py: 'Zhuge' },
      { zh: '慕容', py: 'Murong' },
      { zh: '夏侯', py: 'Xiahou' },
      { zh: '司马', py: 'Sima' },
      { zh: '端木', py: 'Duanmu' },
    ],
  },
];

/** Single-character male given names (~120 chars). */
export const CN_SINGLE_GIVEN_NAMES: readonly ChineseNameEntry[] = [
  { zh: '伟', py: 'Wei' },
  { zh: '强', py: 'Qiang' },
  { zh: '军', py: 'Jun' },
  { zh: '勇', py: 'Yong' },
  { zh: '刚', py: 'Gang' },
  { zh: '磊', py: 'Lei' },
  { zh: '涛', py: 'Tao' },
  { zh: '鹏', py: 'Peng' },
  { zh: '辉', py: 'Hui' },
  { zh: '超', py: 'Chao' },
  { zh: '杰', py: 'Jie' },
  { zh: '峰', py: 'Feng' },
  { zh: '亮', py: 'Liang' },
  { zh: '健', py: 'Jian' },
  { zh: '斌', py: 'Bin' },
  { zh: '明', py: 'Ming' },
  { zh: '波', py: 'Bo' },
  { zh: '龙', py: 'Long' },
  { zh: '威', py: 'Wei' },
  { zh: '东', py: 'Dong' },
  { zh: '华', py: 'Hua' },
  { zh: '平', py: 'Ping' },
  { zh: '康', py: 'Kang' },
  { zh: '宏', py: 'Hong' },
  { zh: '志', py: 'Zhi' },
  { zh: '锋', py: 'Feng' },
  { zh: '虎', py: 'Hu' },
  { zh: '飞', py: 'Fei' },
  { zh: '庆', py: 'Qing' },
  { zh: '凯', py: 'Kai' },
  { zh: '鑫', py: 'Xin' },
  { zh: '浩', py: 'Hao' },
  { zh: '宁', py: 'Ning' },
  { zh: '翔', py: 'Xiang' },
  { zh: '博', py: 'Bo' },
  { zh: '洋', py: 'Yang' },
  { zh: '帆', py: 'Fan' },
  { zh: '毅', py: 'Yi' },
  { zh: '俊', py: 'Jun' },
  { zh: '豪', py: 'Hao' },
  { zh: '宇', py: 'Yu' },
  { zh: '晨', py: 'Chen' },
  { zh: '泽', py: 'Ze' },
  { zh: '轩', py: 'Xuan' },
  { zh: '昊', py: 'Hao' },
  { zh: '睿', py: 'Rui' },
  { zh: '骏', py: 'Jun' },
  { zh: '朗', py: 'Lang' },
  { zh: '硕', py: 'Shuo' },
  { zh: '阳', py: 'Yang' },
  { zh: '铭', py: 'Ming' },
  { zh: '恒', py: 'Heng' },
  { zh: '凡', py: 'Fan' },
  { zh: '哲', py: 'Zhe' },
  { zh: '鸣', py: 'Ming' },
  { zh: '彬', py: 'Bin' },
  { zh: '霖', py: 'Lin' },
  { zh: '锐', py: 'Rui' },
  { zh: '辰', py: 'Chen' },
  { zh: '跃', py: 'Yue' },
  { zh: '铮', py: 'Zheng' },
  { zh: '诚', py: 'Cheng' },
  { zh: '川', py: 'Chuan' },
  { zh: '航', py: 'Hang' },
  { zh: '峻', py: 'Jun' },
  { zh: '燃', py: 'Ran' },
  { zh: '屹', py: 'Yi' },
  { zh: '森', py: 'Sen' },
  { zh: '渊', py: 'Yuan' },
  { zh: '驰', py: 'Chi' },
  { zh: '骁', py: 'Xiao' },
  { zh: '熠', py: 'Yi' },
  { zh: '达', py: 'Da' },
  { zh: '兴', py: 'Xing' },
  { zh: '荣', py: 'Rong' },
  { zh: '盛', py: 'Sheng' },
  { zh: '远', py: 'Yuan' },
  { zh: '越', py: 'Yue' },
  { zh: '扬', py: 'Yang' },
  { zh: '勋', py: 'Xun' },
  { zh: '谦', py: 'Qian' },
  { zh: '涵', py: 'Han' },
  { zh: '瑞', py: 'Rui' },
  { zh: '嘉', py: 'Jia' },
  { zh: '文', py: 'Wen' },
  { zh: '武', py: 'Wu' },
  { zh: '正', py: 'Zheng' },
  { zh: '清', py: 'Qing' },
  { zh: '鸿', py: 'Hong' },
  { zh: '振', py: 'Zhen' },
  { zh: '永', py: 'Yong' },
  { zh: '海', py: 'Hai' },
  { zh: '江', py: 'Jiang' },
  { zh: '云', py: 'Yun' },
  { zh: '松', py: 'Song' },
  { zh: '柏', py: 'Bo' },
  { zh: '林', py: 'Lin' },
  { zh: '洲', py: 'Zhou' },
  { zh: '钧', py: 'Jun' },
  { zh: '尧', py: 'Yao' },
  { zh: '禹', py: 'Yu' },
  { zh: '宸', py: 'Chen' },
  { zh: '熙', py: 'Xi' },
  { zh: '祺', py: 'Qi' },
  { zh: '佑', py: 'You' },
  { zh: '烁', py: 'Shuo' },
  { zh: '恺', py: 'Kai' },
  { zh: '煜', py: 'Yu' },
  { zh: '珩', py: 'Heng' },
  { zh: '璟', py: 'Jing' },
  { zh: '拓', py: 'Tuo' },
  { zh: '岳', py: 'Yue' },
  { zh: '衡', py: 'Heng' },
  { zh: '畅', py: 'Chang' },
  { zh: '策', py: 'Ce' },
  { zh: '韬', py: 'Tao' },
  { zh: '皓', py: 'Hao' },
  { zh: '瀚', py: 'Han' },
  { zh: '耀', py: 'Yao' },
  { zh: '澄', py: 'Cheng' },
  { zh: '凛', py: 'Lin' },
];

/** Two-character given name LEAD characters (~90 chars). */
export const CN_DOUBLE_LEAD_CHARS: readonly ChineseNameEntry[] = [
  { zh: '宇', py: 'Yu' },
  { zh: '子', py: 'Zi' },
  { zh: '浩', py: 'Hao' },
  { zh: '泽', py: 'Ze' },
  { zh: '嘉', py: 'Jia' },
  { zh: '思', py: 'Si' },
  { zh: '柏', py: 'Bo' },
  { zh: '景', py: 'Jing' },
  { zh: '博', py: 'Bo' },
  { zh: '承', py: 'Cheng' },
  { zh: '启', py: 'Qi' },
  { zh: '瑞', py: 'Rui' },
  { zh: '逸', py: 'Yi' },
  { zh: '致', py: 'Zhi' },
  { zh: '展', py: 'Zhan' },
  { zh: '铭', py: 'Ming' },
  { zh: '锦', py: 'Jin' },
  { zh: '星', py: 'Xing' },
  { zh: '辰', py: 'Chen' },
  { zh: '晨', py: 'Chen' },
  { zh: '奕', py: 'Yi' },
  { zh: '亦', py: 'Yi' },
  { zh: '昊', py: 'Hao' },
  { zh: '沐', py: 'Mu' },
  { zh: '佑', py: 'You' },
  { zh: '彦', py: 'Yan' },
  { zh: '润', py: 'Run' },
  { zh: '煦', py: 'Xu' },
  { zh: '钧', py: 'Jun' },
  { zh: '梓', py: 'Zi' },
  { zh: '皓', py: 'Hao' },
  { zh: '瀚', py: 'Han' },
  { zh: '睿', py: 'Rui' },
  { zh: '熙', py: 'Xi' },
  { zh: '宸', py: 'Chen' },
  { zh: '煜', py: 'Yu' },
  { zh: '峻', py: 'Jun' },
  { zh: '璟', py: 'Jing' },
  { zh: '羽', py: 'Yu' },
  { zh: '凌', py: 'Ling' },
  { zh: '靖', py: 'Jing' },
  { zh: '轩', py: 'Xuan' },
  { zh: '骁', py: 'Xiao' },
  { zh: '曜', py: 'Yao' },
  { zh: '昱', py: 'Yu' },
  { zh: '昕', py: 'Xin' },
  { zh: '明', py: 'Ming' },
  { zh: '天', py: 'Tian' },
  { zh: '俊', py: 'Jun' },
  { zh: '文', py: 'Wen' },
  { zh: '正', py: 'Zheng' },
  { zh: '清', py: 'Qing' },
  { zh: '鸿', py: 'Hong' },
  { zh: '宏', py: 'Hong' },
  { zh: '安', py: 'An' },
  { zh: '弘', py: 'Hong' },
  { zh: '敬', py: 'Jing' },
  { zh: '绍', py: 'Shao' },
  { zh: '冠', py: 'Guan' },
  { zh: '德', py: 'De' },
  { zh: '宗', py: 'Zong' },
  { zh: '家', py: 'Jia' },
  { zh: '世', py: 'Shi' },
  { zh: '立', py: 'Li' },
  { zh: '尚', py: 'Shang' },
  { zh: '维', py: 'Wei' },
  { zh: '培', py: 'Pei' },
  { zh: '元', py: 'Yuan' },
  { zh: '云', py: 'Yun' },
  { zh: '卓', py: 'Zhuo' },
  { zh: '朗', py: 'Lang' },
  { zh: '哲', py: 'Zhe' },
  { zh: '腾', py: 'Teng' },
  { zh: '翔', py: 'Xiang' },
  { zh: '耀', py: 'Yao' },
  { zh: '凯', py: 'Kai' },
  { zh: '志', py: 'Zhi' },
  { zh: '振', py: 'Zhen' },
  { zh: '伟', py: 'Wei' },
  { zh: '永', py: 'Yong' },
  { zh: '海', py: 'Hai' },
  { zh: '江', py: 'Jiang' },
  { zh: '晓', py: 'Xiao' },
  { zh: '庆', py: 'Qing' },
  { zh: '鹏', py: 'Peng' },
  { zh: '金', py: 'Jin' },
  { zh: '玉', py: 'Yu' },
  { zh: '昌', py: 'Chang' },
  { zh: '荣', py: 'Rong' },
  { zh: '兴', py: 'Xing' },
  { zh: '盛', py: 'Sheng' },
];

/** Two-character given name TAIL characters (~94 chars). */
export const CN_DOUBLE_TAIL_CHARS: readonly ChineseNameEntry[] = [
  { zh: '轩', py: 'Xuan' },
  { zh: '然', py: 'Ran' },
  { zh: '宇', py: 'Yu' },
  { zh: '豪', py: 'Hao' },
  { zh: '博', py: 'Bo' },
  { zh: '铭', py: 'Ming' },
  { zh: '航', py: 'Hang' },
  { zh: '阳', py: 'Yang' },
  { zh: '霖', py: 'Lin' },
  { zh: '泽', py: 'Ze' },
  { zh: '瑞', py: 'Rui' },
  { zh: '毅', py: 'Yi' },
  { zh: '恒', py: 'Heng' },
  { zh: '诚', py: 'Cheng' },
  { zh: '远', py: 'Yuan' },
  { zh: '哲', py: 'Zhe' },
  { zh: '鸣', py: 'Ming' },
  { zh: '硕', py: 'Shuo' },
  { zh: '朗', py: 'Lang' },
  { zh: '森', py: 'Sen' },
  { zh: '川', py: 'Chuan' },
  { zh: '驰', py: 'Chi' },
  { zh: '骏', py: 'Jun' },
  { zh: '彬', py: 'Bin' },
  { zh: '涵', py: 'Han' },
  { zh: '睿', py: 'Rui' },
  { zh: '勋', py: 'Xun' },
  { zh: '谦', py: 'Qian' },
  { zh: '越', py: 'Yue' },
  { zh: '扬', py: 'Yang' },
  { zh: '帆', py: 'Fan' },
  { zh: '洲', py: 'Zhou' },
  { zh: '宸', py: 'Chen' },
  { zh: '昊', py: 'Hao' },
  { zh: '辰', py: 'Chen' },
  { zh: '尧', py: 'Yao' },
  { zh: '禹', py: 'Yu' },
  { zh: '祺', py: 'Qi' },
  { zh: '佑', py: 'You' },
  { zh: '熙', py: 'Xi' },
  { zh: '烁', py: 'Shuo' },
  { zh: '恺', py: 'Kai' },
  { zh: '煜', py: 'Yu' },
  { zh: '珩', py: 'Heng' },
  { zh: '燃', py: 'Ran' },
  { zh: '屹', py: 'Yi' },
  { zh: '渊', py: 'Yuan' },
  { zh: '骁', py: 'Xiao' },
  { zh: '韬', py: 'Tao' },
  { zh: '皓', py: 'Hao' },
  { zh: '瀚', py: 'Han' },
  { zh: '衡', py: 'Heng' },
  { zh: '杰', py: 'Jie' },
  { zh: '凯', py: 'Kai' },
  { zh: '峰', py: 'Feng' },
  { zh: '涛', py: 'Tao' },
  { zh: '鹏', py: 'Peng' },
  { zh: '翔', py: 'Xiang' },
  { zh: '飞', py: 'Fei' },
  { zh: '辉', py: 'Hui' },
  { zh: '锋', py: 'Feng' },
  { zh: '松', py: 'Song' },
  { zh: '柏', py: 'Bo' },
  { zh: '林', py: 'Lin' },
  { zh: '江', py: 'Jiang' },
  { zh: '海', py: 'Hai' },
  { zh: '龙', py: 'Long' },
  { zh: '威', py: 'Wei' },
  { zh: '东', py: 'Dong' },
  { zh: '光', py: 'Guang' },
  { zh: '亮', py: 'Liang' },
  { zh: '荣', py: 'Rong' },
  { zh: '昌', py: 'Chang' },
  { zh: '盛', py: 'Sheng' },
  { zh: '达', py: 'Da' },
  { zh: '成', py: 'Cheng' },
  { zh: '兴', py: 'Xing' },
  { zh: '安', py: 'An' },
  { zh: '平', py: 'Ping' },
  { zh: '康', py: 'Kang' },
  { zh: '宁', py: 'Ning' },
  { zh: '锐', py: 'Rui' },
  { zh: '伟', py: 'Wei' },
  { zh: '强', py: 'Qiang' },
  { zh: '刚', py: 'Gang' },
  { zh: '勇', py: 'Yong' },
  { zh: '军', py: 'Jun' },
  { zh: '华', py: 'Hua' },
  { zh: '良', py: 'Liang' },
  { zh: '斌', py: 'Bin' },
  { zh: '健', py: 'Jian' },
  { zh: '磊', py: 'Lei' },
  { zh: '波', py: 'Bo' },
];

/**
 * Curated blocklist of awkward Chinese pun / homophone prefixes or full names.
 * Checked against the full Chinese string (`fullName`) using `startsWith`.
 */
const CN_BLOCKED_PREFIXES: readonly string[] = [
  '杜子腾',
  '杜子',
  '史珍',
  '史克',
  '范建',
  '范统',
  '范德',
  '吴能',
  '吴理',
  '吴用',
  '杨伟',
  '魏生',
  '沈经',
  '夏流',
  '胡说',
  '赖皮',
  '梅用',
  '蔡鸡',
  '侯赛',
  '朱头',
  '马桶',
  '高潮',
  '王国',
];

function pickWeightedPool(
  pools: readonly WeightedChinesePool[],
  rand: () => number,
): readonly ChineseNameEntry[] {
  const totalWeight = pools.reduce((sum, p) => sum + p.weight, 0);
  let r = rand() * totalWeight;
  for (const pool of pools) {
    r -= pool.weight;
    if (r < 0) return pool.entries;
  }
  return pools[pools.length - 1].entries;
}

function pickEntry(
  entries: readonly ChineseNameEntry[],
  rand: () => number,
): ChineseNameEntry {
  return entries[Math.floor(rand() * entries.length)];
}

/**
 * Join two Chinese given-name Pinyin syllables per GB/T 28039-2011:
 * insert an apostrophe when the second syllable starts with a, o, or e
 * (e.g. Zi + An -> "Zi'an", Ming + Ao -> "Ming'ao"); otherwise concatenate
 * directly (e.g. Wei + Hao -> "Weihao", Yu + Ning -> "Yuning").
 */
export function joinChineseGivenPinyin(leadPy: string, tailPy: string): string {
  const lowerTail = tailPy.toLowerCase();
  const needsApostrophe =
    lowerTail.startsWith('a') ||
    lowerTail.startsWith('o') ||
    lowerTail.startsWith('e');
  return needsApostrophe ? `${leadPy}'${lowerTail}` : `${leadPy}${lowerTail}`;
}

function isAwkwardChineseCombo(
  surname: ChineseNameEntry,
  givenChars: readonly ChineseNameEntry[],
): boolean {
  const givenZh = givenChars.map((c) => c.zh).join('');
  const fullZh = surname.zh + givenZh;

  // Reject surname character echoed inside the given name (e.g. 林宇林, 江长江)
  for (const ch of givenChars) {
    if (surname.zh.includes(ch.zh)) return true;
  }

  // Reject single-char given name with identical pinyin to surname (e.g. 李立 Li Li, 陈晨 Chen Chen)
  if (
    givenChars.length === 1 &&
    givenChars[0].py.toLowerCase() === surname.py.toLowerCase()
  ) {
    return true;
  }

  // Reject double-char given name with duplicate char or duplicate pinyin (e.g. 浩浩, 昊浩)
  if (givenChars.length === 2) {
    if (givenChars[0].zh === givenChars[1].zh) return true;
    if (givenChars[0].py.toLowerCase() === givenChars[1].py.toLowerCase()) {
      return true;
    }
  }

  // Reject known awkward homophones/puns
  for (const blocked of CN_BLOCKED_PREFIXES) {
    if (fullZh.startsWith(blocked)) return true;
  }

  return false;
}

/**
 * Generate a realistic Chinese player name with exact paired Pinyin.
 *
 * @param options.random Deterministic RNG in `[0, 1)` (defaults to `Math.random`).
 */
export function generateChinesePlayerName(options?: {
  random?: () => number;
}): GeneratedChineseName {
  const rand = options?.random ?? Math.random;

  const surnamePool = pickWeightedPool(CN_SURNAME_TIERS, rand);
  const surname = pickEntry(surnamePool, rand);
  const isCompoundSurname = surname.zh.length > 1;

  // ~25% single-char given name, ~75% double-char given name (compound surnames: 10% / 90%)
  const singleChance = isCompoundSurname ? 0.1 : 0.25;
  const useSingle = rand() < singleChance;

  for (let attempt = 0; attempt < 12; attempt++) {
    if (useSingle) {
      const ch = pickEntry(CN_SINGLE_GIVEN_NAMES, rand);
      if (attempt < 11 && isAwkwardChineseCombo(surname, [ch])) continue;
      return {
        fullName: `${surname.zh}${ch.zh}`,
        latinName: `${surname.py} ${ch.py}`,
        firstName: ch.zh,
        lastName: surname.zh,
        firstNameLatin: ch.py,
        lastNameLatin: surname.py,
      };
    }

    const lead = pickEntry(CN_DOUBLE_LEAD_CHARS, rand);
    const tail = pickEntry(CN_DOUBLE_TAIL_CHARS, rand);
    if (attempt < 11 && isAwkwardChineseCombo(surname, [lead, tail])) continue;

    const givenZh = `${lead.zh}${tail.zh}`;
    const givenPy = joinChineseGivenPinyin(lead.py, tail.py);
    return {
      fullName: `${surname.zh}${givenZh}`,
      latinName: `${surname.py} ${givenPy}`,
      firstName: givenZh,
      lastName: surname.zh,
      firstNameLatin: givenPy,
      lastNameLatin: surname.py,
    };
  }

  // Unreachable in practice because attempt === 11 always returns above.
  return {
    fullName: `${surname.zh}宇轩`,
    latinName: `${surname.py} Yuxuan`,
    firstName: '宇轩',
    lastName: surname.zh,
    firstNameLatin: 'Yuxuan',
    lastNameLatin: surname.py,
  };
}
