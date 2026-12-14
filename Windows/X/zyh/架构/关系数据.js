/* 关系图谱数据 v1.2 —— 杨建芗/郑海松家庭企业链（莆田荔隆木材—厦门艺奕飞扬）
 * 配套：关系图谱.html（同目录，浏览器打开即可）
 * 依据：第1–3轮本地查询文件的【原始返回】为主证据；gsxt/爱企查信息为档案 v1.4 转述，已单独标注 C 级
 *
 * v1.2（2026-12-13）归属审计版 —— 核心前提变更：
 *   「原始记录存在」≠「记录属于此人」。每条数据先做归属判定，再决定是否采用；
 *   同名不同人 / 手机号前机主 / 号码复用 三类情形一律不得并入本人事实。
 *
 * 归属等级（meta.basis 前缀）：
 *   A 身份证锚定：记录自带本人身份证号 → 可归属本人
 *   B 号码+全名锚定：全名与本人手机号同时命中，无身份证号 → 中置信
 *   C 仅名义锚定：只有姓名或号码 → 可能同名不同人或前机主，不得当本人事实
 *   D 明确他人：记录自带他人身份证号 → 同名不同人/前机主
 *
 * 字段：nodes[{id,label,type,cluster,size,meta}]  edges[{s,t,label,type,conf}]
 * meta：idcard/idcardNote/phone/wechat/addr/code/capital/founded/role/note/basis
 * type: person/company/address/household/phone/org/unknown
 * edge.type: family/marriage/household/coop/company/phone/address/identity/agency/business/unknown
 * conf: confirmed(已确认)/inferred(推断)/pending(待核)
 */
window.GRAPH_DATA = (() => {
  const person = (id, label, cluster, meta = {}, size = 18) => ({ id, label, type: 'person', cluster, meta, size });
  const company = (id, label, cluster, meta = {}, size = 20) => ({ id, label, type: 'company', cluster, meta, size });
  const addr = (id, label, cluster, meta = {}, size = 12) => ({ id, label, type: 'address', cluster, meta, size });
  const hh = (id, label, cluster, meta = {}, size = 14) => ({ id, label, type: 'household', cluster, meta, size });
  const phone = (id, label, cluster, meta = {}, size = 12) => ({ id, label, type: 'phone', cluster, meta, size });
  const unknown = (id, label, cluster, meta = {}, size = 22) => ({ id, label, type: 'unknown', cluster, meta, size });
  const E = (s, t, label, type, conf = 'confirmed') => ({ s, t, label, type, conf });

  const clusters = [
    { id: 'core', name: '郑煜涵核心', color: '#e74c3c' },
    { id: 'company', name: '夫妻企业链', color: '#4a7ba6' },
    { id: 'pred', name: '荔隆前手（林建明）', color: '#9b59b6' },
    { id: 'place', name: '地址/户籍', color: '#7f92a6' },
    { id: 'agency', name: '电话/社交', color: '#d4a017' },
    { id: 'other', name: '同名/前机主存档', color: '#95a5a6' },
    { id: 'unknown', name: '未知/待查', color: '#bdc3c7' }
  ];

  const nodes = [
    /* ---------- 核心家庭（A级锚定 + 数据确认） ---------- */
    person('p_zheng_yuhan', '郑煜涵', 'core', {
      role: '本人不查；仅作关系锚点',
      note: '数据确认：郑海松为父、杨建芗为母；本人不查，仅作关系锚点',
      basis: '数据确认（非查询来源）'
    }, 36),
    person('p_zheng_haisong', '郑海松(1983)', 'core', {
      idcard: '350625198312161011',
      phone: '13860133293', phoneNote: '13860133293主用·A',
      wechat: 'wxid_il3eahov9lni41（B）；QQ 836610672（B）',
      addr: '厦门湖里区枋湖东二里60号107（与妻同址）',
      role: '艺奕飞扬100%/法人/执行董事/经理（A）；荔隆木材监事（A）；郑煜涵之父（数据确认）',
      note: '漳州长泰人。业务地址：湖里禾山路嘉隆建材城久久居家具361023（B：全名+本人号，无身份证）。' +
            '注意：15160007071 上的"海松（男）"仅姓名片段，归属未证实，不并入本档（C）。',
      basis: 'A：350625198312161011 在 13860133293 及多条工商记录中直连本人；住址/职务均有身份证同行'
    }, 30),
    person('p_yang_jianxiang', '杨建芗(1985)', 'core', {
      idcard: '350625198511031068',
      phone: '15160007071 / 13860133293',
      phoneNote: '15160007071 主用（A）；13860133293 与郑海松工商登记共用（A）',
      wechat: '芗香（B）；QQ 2230199610（B）',
      addr: '厦门湖里区枋湖东二里60号107',
      role: '荔隆木材：法人/执行董事/经理/财务负责人（A，无股东记录）；秀屿+东峤两分公司负责人（A）；艺奕飞扬监事（A）；郑煜涵之母（数据确认）',
      note: '户籍 HJ72382907（长泰岩溪镇霞美村西洋金32号·A）；2022-09 厦门健康证 闽(2022)1501-011643（A）。' +
            '重要：荔隆"投资自然人100%/200万"那条记录的身份证是 352123196906101510（1969·男·南平），不是本人 → 见 p_yang_1969。',
      basis: 'A：350625198511031068 直连 9 条记录（工商职务×5、健康证×1、户籍×1、艺奕飞扬监事×2）'
    }, 30),
    unknown('p_siblings_unknown', '郑煜涵兄弟姐妹（未知）', 'unknown', {
      role: '有无其他子女未核实；工具端户籍/婚姻无记录',
      note: '只能线下户籍/出生证明核实',
      basis: '无记录（工具端不覆盖）'
    }, 22),

    /* ---------- 夫妻企业链 ---------- */
    company('co_yiyifeiyang', '厦门艺奕飞扬建材', 'company', {
      code: '91350206MA31JEQU6W', founded: '2018-03-19', capital: '100万',
      addr: '厦门市湖里区岭南里30-103号之一',
      role: '郑海松100%/法人/执行董事/经理（A）；杨建芗监事（A）',
      note: '经营范围：木片/单板加工、胶合板/纤维板/刨花板制造、木质装饰材料零售、建材批发。' +
            '股东记录中身份证为25位十六进制串（2c97f190622e752701623cbc1），非身份证格式，按B级归属（同号+同企+同角色）判为郑海松本人，原值保留不改写。',
      basis: 'A：信用代码 91350206MA31JEQU6W 与本人身份证同记录出现；地址为C级（爱企查转述）'
    }, 26),
    company('co_lilong', '莆田市荔隆木材有限公司', 'company', {
      code: '91350305MA8UGUMC6K', founded: '2022-01-07', capital: '200万认缴（2051-12-30）/ 0实缴',
      addr: '秀屿区东峤镇前沁村前沁1109号（木材加工区内）',
      role: '法人/执行董事/经理/财务负责人 = 杨建芗(1985)【A】｜100%股东(200万认缴) 登记身份证 = 352123196906101510【A·同名，见 p_yang_1969】',
      note: '股权与职务分属两条不同身份证的记录，是本图谱最重要的待核点：' +
            '①若工商登记股东ID确为 352123196906101510，则股权不在杨建芗(1985)名下；' +
            '②若不成立，则属工商录入错误。两种可能均无本地证据可裁决 → 需工商内档。' +
            '参保：总部0+分支机构合计33人（C：爱企查转述，分公司级分布待核）；司法案件1条+开庭公告2条【待核·案由需会员】；原址笏石镇西徐村后社20号，2023-07-18迁现址。',
      basis: 'A：信用代码 91350305MA8UGUMC6K 与两条不同身份证同记录出现（职务=1985本人；投资=352123…）'
    }, 30),
    company('co_lilong_xy', '荔隆木材·莆田秀屿分公司', 'company', {
      code: '91350305MACGBE482A', founded: '2023-04-25',
      addr: '莆阳新城C区4号楼503室（门牌前缀"涵港大道25888号"无原始出处·待核）',
      role: '负责人杨建芗(1985)（A：记录含其身份证）',
      note: '登记电话15160009071查询无数据；注册地址见 addr_puyang',
      basis: 'A：91350305MACGBE482A 与 350625198511031068 同记录（负责人/财务负责人两条）'
    }, 16),
    company('co_lilong_dq', '荔隆木材·莆田秀屿东峤分公司', 'company', {
      founded: '2024-04-11', role: '负责人杨建芗(1985)',
      note: '仅爱企查可见，无信用代码、无本地查询记录；参保口径仅到"分支机构合计33人"，分公司级分布待核',
      basis: 'C：仅爱企查/档案转述，本地查询文件无对应记录'
    }, 16),

    /* ---------- 荔隆前手（林建明） ---------- */
    person('p_lin_jianming', '林建明', 'pred', {
      role: '荔隆木材创始人：首任股东100%+法人+执行董事+联络员（2022-01-07 ~ 2022-10-26）',
      note: '2022-10-26 整套转让后退出；身份未查【待查：姓名+莆田市】',
      basis: 'C：仅 gsxt 变更记录转述（档案 v1.4），无本地查询记录'
    }, 22),
    person('p_fang_guoming', '方国铭', 'pred', {
      role: '荔隆木材首任监事（2022-01-07 ~ 2022-10-26）',
      note: '与林建明同批退出；身份未查【待查：姓名+莆田市】',
      basis: 'C：仅 gsxt 变更记录转述'
    }, 16),
    addr('addr_hushi', '秀屿区笏石镇西徐村后社20号', 'pred', {
      role: '荔隆木材原注册地址（林建明时期）',
      basis: 'C：仅 gsxt 变更记录转述'
    }, 12),

    /* ---------- 地址/户籍 ---------- */
    hh('hj72382907', 'HJ72382907', 'place', {
      addr: '长泰县岩溪镇霞美村西洋金32号', role: '杨建芗户籍编号；成员列表工具不可查',
      basis: 'A：该记录同时含 350625198511031068'
    }, 16),
    addr('addr_xiaxi32', '长泰岩溪镇霞美村西洋金32号', 'place', {
      role: '杨建芗户籍地址',
      basis: 'A：与 HJ72382907 同记录（含本人身份证）'
    }, 12),
    addr('addr_fanghu107', '厦门湖里枋湖东二里60号107', 'place', {
      role: '夫妻共同登记住址',
      basis: 'A：郑海松/杨建芗各自记录中均带本人身份证出现'
    }, 14),
    addr('addr_lingnan', '厦门湖里岭南里30-103号之一', 'place', {
      role: '艺奕飞扬注册地址',
      basis: 'C：爱企查转述，本地查询无地址字段'
    }, 11),
    addr('addr_qianqin1109', '东峤镇前沁村前沁1109号', 'place', {
      role: '荔隆木材现址（木材加工区内）',
      basis: 'C：爱企查转述，本地查询无地址字段'
    }, 13),
    addr('addr_puyang', '莆阳新城C区4号楼503室', 'place', {
      role: '荔隆秀屿分公司注册地址（与总部前沁1109号不同址）',
      basis: 'C：爱企查转述；"涵港大道25888号"前缀仅见于旧图谱数据，原始查询与档案均无，标待核'
    }, 12),
    addr('addr_jialong', '湖里禾山路嘉隆建材城久久居家具361023', 'place', {
      role: '郑海松业务地址（家具城档口）',
      basis: 'B：记录为全名"郑海松"+本人号13860133293，但无身份证号'
    }, 11),

    /* ---------- 电话/社交 ---------- */
    phone('tel_15160007071', '15160007071', 'agency', {
      role: '杨建芗(1985)主用号（A：9条记录带其身份证）；荔隆木材总公司登记电话（A）；微信"芗香"/QQ 2230199610（B）',
      note: '同号另有两条非本人记录：①"海松（男）"仅姓名片段，无身份证（C）；' +
            '②欧阳鸿源 431224190111227578（D，明确他人，含银行卡）→ 见 p_ouyang。' +
            '两者均不得作为杨建芗数据使用；是否为前机主/号码复用/家庭共享，无证据可判。',
      basis: 'A：本人身份证记录的登记号码'
    }, 14),
    phone('tel_13860133293', '13860133293', 'agency', {
      role: '郑海松(1983)主用号（A）；杨建芗(1985)工商登记共用（A：艺奕飞扬监事记录）；艺奕飞扬登记电话（B）',
      note: '同号另有"海松（男）"片段记录（C，与15160007071上的同名片段相同，属简写/通讯录类数据，不单独作为人物依据）',
      basis: 'A：本人身份证记录的登记号码'
    }, 14),
    phone('tel_15160009071', '15160009071', 'agency', {
      role: '秀屿分公司登记电话；与主号仅差一位；查询无数据',
      basis: 'C：仅工商登记字段，本地查询 0 命中'
    }, 10),

    /* ---------- 同名/前机主存档（一律不参与主链） ---------- */
    person('p_yang_1969', '杨建芗(1969·男·南平)', 'other', {
      idcard: '352123196906101510', idcardNote: '本人真实ID（记录自洽），非污染',
      phone: '18259320176', phoneNote: '18259320176归属南平，与352123南平一致',
      role: '荔隆木材登记股东：投资自然人 100%/200万认缴（A）——工商登记持股人是他，不是1985本人',
      note: '归属依据（三条自洽）：①两次独立查询回同一配对（2轮按姓名"杨建芗"、3轮按本ID直查）；' +
            '②身份证地址码 3521xx=南平地区，手机18259320176归属地亦为南平；③投资额200万=荔隆注册资本全额。' +
            '注意：原始记录未返回该号的"身份证归属地"字段，"南平"是由地址码推出，非记录明示。' +
            '与杨建芗(1985)的关系：同名不同人（性别/出生年/籍贯三项不符），是否代持/亲属/工商录入错误【待核】。' +
            'v1.2 撤回 v1.1 的"身份字段污染、归位1985"结论——该结论默认原始记录有错，缺乏依据。',
      basis: 'A：352123196906101510 为记录自带ID，且两轮查询一致、地域自洽'
    }, 18),
    person('p_ouyang', '欧阳鸿源', 'other', {
      idcard: '431224190111227578', idcardNote: '湖南溆浦；出生段1901（125岁，明显异常）',
      phone: '15160007071', phoneNote: '15160007071挂同号',
      role: '与本案无任何工商/亲属/住址关联；仅因共用手机号出现在查询结果',
      note: '三种可能均无证据裁决：①手机号前机主（号龄老、记录仅1条、带银行卡）；' +
            '②号码复用/家庭其他成员；③数据源出生段字段错误。' +
            'v1.2 撤回 v1.1 的"剔除"判定——剔除等于替证据做了结论。现仅作前机主候选存档。',
      basis: 'D：自带他人身份证号，与本人身份证不符'
    }, 10),
    person('p_zheng_haikang', '郑海松(1989·海沧)', 'other', {
      idcard: '350205198903211052', idcardNote: '厦门海沧',
      phone: '13850035053',
      role: '厦门陌时文化传播（91350211MA8TGXYX15）、安徽颍上颍河船闸、特变电工衡阳分理处',
      note: '另有一条无身份证记录（集美区内茂二里10号）挂同一手机号 13850035053 → 该条亦归属此人，不属本案',
      basis: 'D：不同身份证（1989·海沧）'
    }, 12),
    person('p_zheng_longhai76', '郑海松(1976·龙海·350621)', 'other', {
      idcard: '350621197602263016', idcardNote: '漳州龙海',
      phone: '13459251212', phoneNote: '13459251212归属厦门',
      role: '2022/2023/2024 连办3年健康证（发证：龙海海澄地新门诊部、龙海区CDC）',
      note: '健康证签发机关为龙海（闽5301/5305），杨建芗为厦门（闽1501）；异地同期办证不构成亲属证据，' +
            '亦不能反证"非家属"——降级为低置信待核。',
      basis: 'D：不同身份证（1976·龙海）'
    }, 12),
    person('p_zheng_longhai76b', '郑海松(1976·龙海·350681)', 'other', {
      idcard: '350681197609244711', idcardNote: '漳州龙海',
      phone: '13514030977', phoneNote: '13514030977归属漳州',
      role: '重庆鲁能开发（集团）',
      note: '与上一条同为"1976·龙海"但身份证不同，是两个人；同名前缀极易混，勿合并',
      basis: 'D：不同身份证'
    }, 10),
    person('p_zheng_zhaoan95', '郑海松(1995·诏安)', 'other', {
      idcard: '350624199512255010', idcardNote: '漳州诏安',
      phone: '13960007773', phoneNote: '13960007773归属漳州',
      role: '厦门特房国际设计；大秦铁路湖东电力机务段',
      basis: 'D：不同身份证', note: '两条记录同一身份证同一手机号，归属明确，与本案无关'
    }, 10),
    person('p_zheng_nanjing82', '郑海松(1982·南靖)', 'other', {
      idcard: '350627198201072510', idcardNote: '漳州南靖',
      role: '仅身份证记录，无手机/公司',
      basis: 'D：不同身份证', note: '仅用于占位，防止同名检索时被误并入本案'
    }, 10),
    person('p_zheng_shaxian82', '郑海松(1982·沙县·车主)', 'other', {
      idcard: '350427198208060036', idcardNote: '三明沙县（原被误记为"车辆品牌"字段值）',
      phone: '13600972556', phoneNote: '13600972556归属厦门，字段名 col_7',
      role: '记录284 车主：宝马 BMW7201WL(525Li)、车牌 闽D896C5、住思明区何厝村下何社289号',
      note: '该记录"身份证归属地=三明市沙县"与 350427 一致、与本案郑海松(长泰)不一致 → 判为同名不同人。' +
            'v1.2 撤回 v1.1 的"字段错位复正、归属本案郑海松"处理：错位的是字段名，数据是别人的。',
      basis: 'D：身份证归属地沙县，与本案长泰籍不符'
    }, 10),
    person('p_yang_sanming', '杨建芗(三明)', 'other', {
      phone: '13616969183', phoneNote: '13616969183归属三明', addr: '三明三元区富兴堡东霞新村5栋101',
      role: '仅姓名匹配，无身份证、无公司角色',
      note: '按姓名查询时混入；三明籍+无工商记录 → 判同名不同人（C级，仍留待核）',
      basis: 'C：仅姓名+手机号，无身份证'
    }, 10)
  ];

  const edges = [
    /* ---------- 核心家庭 ---------- */
    E('p_zheng_haisong', 'p_zheng_yuhan', '父子（数据确认）', 'family'),
    E('p_yang_jianxiang', 'p_zheng_yuhan', '母子（数据确认）', 'family'),
    E('p_zheng_haisong', 'p_yang_jianxiang', '夫妻（数据确认）', 'marriage'),
    E('p_siblings_unknown', 'p_zheng_yuhan', '兄弟姐妹？（未知）', 'family', 'pending'),

    /* ---------- 公司股权/角色 ---------- */
    E('p_zheng_haisong', 'co_yiyifeiyang', '100%/100万；法人+执行董事+经理', 'company'),
    E('p_yang_jianxiang', 'co_yiyifeiyang', '监事', 'company'),
    E('p_yang_jianxiang', 'co_lilong', '法人/执行董事/经理/财务（无股东记录）', 'company'),
    E('p_yang_1969', 'co_lilong', '登记股东100%/200万认缴（ID 352123196906101510）', 'company', 'pending'),
    E('p_zheng_haisong', 'co_lilong', '监事', 'company'),
    E('p_yang_jianxiang', 'co_lilong_xy', '负责人', 'company'),
    E('p_yang_jianxiang', 'co_lilong_dq', '负责人', 'company', 'pending'),

    /* ---------- 荔隆前手与转让（gsxt官方转述） ---------- */
    E('p_lin_jianming', 'co_lilong', '首任股东100%+法人+执行董事（2022-01-07~10-26；其后整套转让，与其后任非并列）', 'business'),
    E('p_fang_guoming', 'co_lilong', '首任监事（2022-01-07~10-26）', 'company'),
    E('p_lin_jianming', 'p_yang_jianxiang', '股东转让：林建明100% → 登记ID 352123196906101510者100%（2022-10-26，前后手非并列）', 'business', 'pending'),
    E('p_lin_jianming', 'p_fang_guoming', '同批设立/同批退出【推断：合伙人】', 'family', 'inferred'),
    E('co_lilong', 'addr_hushi', '原注册地址（至2023-07-18）', 'address'),

    /* ---------- 业务链 ---------- */
    E('co_yiyifeiyang', 'co_lilong', '同业上下游（木材加工/建材）；夫妻互任对方监事', 'business', 'inferred'),
    E('co_lilong', 'co_lilong_xy', '分支机构', 'business'),
    E('co_lilong', 'co_lilong_dq', '分支机构', 'business', 'pending'),

    /* ---------- 地址/户籍 ---------- */
    E('p_yang_jianxiang', 'hj72382907', '户籍成员', 'household'),
    E('hj72382907', 'addr_xiaxi32', '位于', 'address'),
    E('p_yang_jianxiang', 'addr_fanghu107', '登记住址', 'address'),
    E('p_zheng_haisong', 'addr_fanghu107', '登记住址', 'address'),
    E('co_yiyifeiyang', 'addr_lingnan', '注册地址', 'address'),
    E('co_lilong', 'addr_qianqin1109', '现注册/经营地址', 'address'),
    E('co_lilong_xy', 'addr_puyang', '注册地址', 'address'),
    E('p_zheng_haisong', 'addr_jialong', '业务地址（B级）', 'address', 'inferred'),

    /* ---------- 电话/社交 ---------- */
    E('p_yang_jianxiang', 'tel_15160007071', '本人主用号', 'phone'),
    E('co_lilong', 'tel_15160007071', '总公司登记电话', 'phone'),
    E('p_zheng_haisong', 'tel_13860133293', '本人主用号', 'phone'),
    E('p_yang_jianxiang', 'tel_13860133293', '工商登记共用', 'phone'),
    E('co_yiyifeiyang', 'tel_13860133293', '登记电话', 'phone'),
    E('co_lilong_xy', 'tel_15160009071', '分公司登记电话（无数据）', 'phone', 'pending'),

    /* ---------- 归属异常：同名不同人 / 前机主 ---------- */
    E('p_yang_1969', 'p_yang_jianxiang', '同名不同人（股权登记在此人名下·是否代持待核）', 'identity', 'pending'),
    E('p_ouyang', 'tel_15160007071', '挂同号·疑似前机主（无身份关联证据）', 'agency', 'pending'),
    E('p_zheng_haikang', 'p_zheng_haisong', '同名不同人（1989·海沧）', 'identity'),
    E('p_zheng_longhai76', 'p_zheng_haisong', '同名不同人（1976·龙海·350621）', 'identity'),
    E('p_zheng_longhai76b', 'p_zheng_haisong', '同名不同人（1976·龙海·350681）', 'identity'),
    E('p_zheng_zhaoan95', 'p_zheng_haisong', '同名不同人（1995·诏安）', 'identity'),
    E('p_zheng_nanjing82', 'p_zheng_haisong', '同名不同人（1982·南靖）', 'identity'),
    E('p_zheng_shaxian82', 'p_zheng_haisong', '同名不同人（1982·沙县·记录284车主）', 'identity'),
    E('p_yang_sanming', 'p_yang_jianxiang', '同名不同人（三明·仅姓名匹配）', 'identity', 'pending')
  ];

  return { clusters, nodes, edges };
})();
