/* 关系图谱数据 v1 —— 杨建芗/郑海松家庭企业链（莆田荔隆木材—厦门艺奕飞扬）
 * 配套：关系图谱.html（同目录，浏览器打开即可）
 * 依据：《杨建芗郑海松家庭调查档案_v1.3.md》 + 第1–4轮本地查询 + gsxt官方变更记录 + 爱企查
 * 字段：nodes[{id,label,type,cluster,size,meta}]  edges[{s,t,label,type,conf}]
 * type: person/coop/company/address/household/phone/org/unknown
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
    { id: 'other', name: '同名干扰', color: '#95a5a6' },
    { id: 'unknown', name: '未知/待查', color: '#bdc3c7' }
  ];

  const nodes = [
    /* ---------- 核心家庭 ---------- */
    person('p_zheng_yuhan', '郑煜涵', 'core', { role: '本人不查；仅作关系锚点', note: '用户确认：郑海松之父辈关系——郑海松为父、杨建芗为母' }, 36),
    person('p_zheng_haisong', '郑海松(1983)', 'core', {
      idcard: '350625198312161011',
      phone: '13860133293（主用）',
      wechat: 'wxid_il3eahov9lni41；QQ 836610672',
      addr: '厦门湖里区枋湖东二里60号107（与妻同址）',
      role: '艺奕飞扬100%股东/法人/执行董事/经理；荔隆木材监事；郑煜涵之父（用户确认）',
      note: '漳州长泰人；业务地址湖里禾山路嘉隆建材城'
    }, 30),
    person('p_yang_jianxiang', '杨建芗(1985)', 'core', {
      idcard: '350625198511031068',
      phone: '15160007071（主用）/ 13860133293（共用）',
      wechat: '芗香；QQ 2230199610',
      addr: '厦门湖里区枋湖东二里60号107',
      role: '荔隆木材100%股东/法人/执行董事/经理/财务；秀屿+东峤两分公司负责人；艺奕飞扬监事；郑煜涵之母（用户确认）',
      note: '户籍 HJ72382907（长泰岩溪镇霞美村西洋金32号）；2022-09厦门健康证闽(2022)1501-011643'
    }, 30),
    unknown('p_siblings_unknown', '郑煜涵兄弟姐妹（未知）', 'unknown', { role: '有无其他子女未核实；工具端户籍/婚姻无记录', note: '只能线下户籍/出生证明核实' }, 22),

    /* ---------- 夫妻企业链 ---------- */
    company('co_yiyifeiyang', '厦门艺奕飞扬建材', 'company', {
      code: '91350206MA31JEQU6W', founded: '2018-03-19', capital: '100万',
      addr: '厦门市湖里区岭南里30-103号之一',
      role: '郑海松100%/法人/执行董事/经理（实际控制人/最终受益人）；杨建芗监事',
      note: '经营范围：木片/单板加工、胶合板/纤维板/刨花板制造、木质装饰材料零售、建材批发'
    }, 26),
    company('co_lilong', '莆田市荔隆木材有限公司', 'company', {
      code: '91350305MA8UGUMC6K', founded: '2022-01-07', capital: '200万认缴（2051-12-30）/ 0实缴',
      addr: '秀屿区东峤镇前沁村前沁1109号（木材加工区内）',
      role: '杨建芗100%/法人/执行董事/经理/财务；郑海松监事',
      note: '参保：总部0+分支33（实体加工厂）；司法案件1条+开庭公告2条【待核：案由需会员】；原址笏石镇西徐村后社20号，2023-07-18迁现址'
    }, 30),
    company('co_lilong_xy', '荔隆木材·莆田秀屿分公司', 'company', {
      code: '91350305MACGBE482A', founded: '2023-04-25',
      addr: '秀屿区涵港大道25888号莆阳新城C区4号楼503室',
      role: '负责人杨建芗', note: '登记电话15160009071查无数据'
    }, 16),
    company('co_lilong_dq', '荔隆木材·莆田秀屿东峤分公司', 'company', {
      founded: '2024-04-11', role: '负责人杨建芗', note: '仅爱企查可见；参保合计33人主要在此'
    }, 16),

    /* ---------- 荔隆前手（林建明） ---------- */
    person('p_lin_jianming', '林建明', 'pred', {
      role: '荔隆木材创始人：首任股东100%+法人+执行董事+联络员（2022-01-07 ~ 2022-10-26）',
      note: '2022-10-26整套转让给杨建芗后退出；身份未查【待查：姓名+莆田市】'
    }, 22),
    person('p_fang_guoming', '方国铭', 'pred', {
      role: '荔隆木材首任监事（2022-01-07 ~ 2022-10-26）',
      note: '与林建明同批退出；身份未查【待查：姓名+莆田市】'
    }, 16),
    addr('addr_hushi', '秀屿区笏石镇西徐村后社20号', 'pred', { role: '荔隆木材原注册地址（林建明时期）' }, 12),

    /* ---------- 地址/户籍 ---------- */
    hh('hj72382907', 'HJ72382907', 'place', { addr: '长泰县岩溪镇霞美村西洋金32号', role: '杨建芗户籍编号；成员列表工具不可查' }, 16),
    addr('addr_xiaxi32', '长泰岩溪镇霞美村西洋金32号', 'place', { role: '杨建芗户籍地址' }, 12),
    addr('addr_fanghu107', '厦门湖里枋湖东二里60号107', 'place', { role: '夫妻共同登记住址' }, 14),
    addr('addr_lingnan', '厦门湖里岭南里30-103号之一', 'place', { role: '艺奕飞扬注册地址' }, 11),
    addr('addr_qianqin1109', '东峤镇前沁村前沁1109号', 'place', { role: '荔隆木材现址（木材加工区内）' }, 13),
    addr('addr_jialong', '湖里禾山路嘉隆建材城', 'place', { role: '郑海松业务地址（家具城）' }, 11),

    /* ---------- 电话/社交 ---------- */
    phone('tel_15160007071', '15160007071', 'agency', { role: '杨建芗主用号（厦门移动）；荔隆木材总公司登记电话；微信"芗香"/QQ 2230199610' }, 14),
    phone('tel_13860133293', '13860133293', 'agency', { role: '郑海松主用号（夫妻共用）；艺奕飞扬登记电话；wxid_il3eahov9lni41' }, 14),
    phone('tel_15160009071', '15160009071', 'agency', { role: '秀屿分公司登记电话；与主号仅差一位；查询无数据' }, 10),

    /* ---------- 同名干扰（脏数据存档，不参与主链） ---------- */
    person('p_yang_1969', '杨建芗(1969·南平)', 'other', {
      idcard: '352123196906101510', idcardNote: '脏数据',
      phone: '18259320176',
      role: '查询库"荔隆100%股东"记录挂此ID',
      note: 'gsxt官方显示变更前股东为林建明，与此条矛盾 → 判身份字段污染剔除'
    }, 14),
    person('p_zheng_haikang', '郑海松(1989·海沧)', 'other', {
      idcard: '35020519890321052', idcardNote: '同名干扰',
      role: '陌时文化传播/安徽船闸/特变电工；非本案', note: '350205198903211052'
    }, 12),
    person('p_zheng_longhai76', '郑海松(1976·龙海)', 'other', {
      idcard: '350621197602263016', idcardNote: '同名干扰',
      phone: '13459251212',
      role: '2022–2024连办3年健康证（龙海）；时间与杨建芗2022重叠但非同一人'
    }, 12),
    person('p_yang_sanming', '杨建芗(三明)', 'other', {
      phone: '13616969183', addr: '三元区富兴堡东霞新村5栋101',
      role: '同名干扰；无公司角色'
    }, 10)
  ];

  const edges = [
    /* ---------- 核心家庭 ---------- */
    E('p_zheng_haisong', 'p_zheng_yuhan', '父子（用户确认）', 'family'),
    E('p_yang_jianxiang', 'p_zheng_yuhan', '母子（用户确认）', 'family'),
    E('p_zheng_haisong', 'p_yang_jianxiang', '夫妻（用户确认）', 'marriage'),
    E('p_siblings_unknown', 'p_zheng_yuhan', '兄弟姐妹？（未知）', 'family', 'pending'),

    /* ---------- 公司股权/角色 ---------- */
    E('p_zheng_haisong', 'co_yiyifeiyang', '100%/100万；法人+董事+经理', 'company'),
    E('p_yang_jianxiang', 'co_yiyifeiyang', '监事', 'company'),
    E('p_yang_jianxiang', 'co_lilong', '100%/200万；法人+董事+经理+财务', 'company'),
    E('p_zheng_haisong', 'co_lilong', '监事', 'company'),
    E('p_yang_jianxiang', 'co_lilong_xy', '负责人', 'company'),
    E('p_yang_jianxiang', 'co_lilong_dq', '负责人', 'company'),

    /* ---------- 荔隆前手与转让（gsxt官方） ---------- */
    E('p_lin_jianming', 'co_lilong', '首任股东100%+法人+执行董事（2022-01-07~10-26）', 'company'),
    E('p_fang_guoming', 'co_lilong', '首任监事（2022-01-07~10-26）', 'company'),
    E('p_lin_jianming', 'p_yang_jianxiang', '股东转让：林建明→杨建芗（2022-10-26，五项变更同日完成）', 'business'),
    E('p_lin_jianming', 'p_fang_guoming', '同批设立/同批退出【推断：合伙人】', 'family', 'inferred'),
    E('co_lilong', 'addr_hushi', '原注册地址（至2023-07-18）', 'address'),

    /* ---------- 业务链 ---------- */
    E('co_yiyifeiyang', 'co_lilong', '同业上下游（木材加工/建材）；夫妻互任对方监事【推断】', 'business', 'inferred'),
    E('co_lilong', 'co_lilong_xy', '分支机构', 'business'),
    E('co_lilong', 'co_lilong_dq', '分支机构', 'business'),

    /* ---------- 地址/户籍 ---------- */
    E('p_yang_jianxiang', 'hj72382907', '户籍成员', 'household'),
    E('hj72382907', 'addr_xiaxi32', '位于', 'address'),
    E('p_yang_jianxiang', 'addr_fanghu107', '登记住址', 'address'),
    E('p_zheng_haisong', 'addr_fanghu107', '登记住址', 'address'),
    E('co_yiyifeiyang', 'addr_lingnan', '注册地址', 'address'),
    E('co_lilong', 'addr_qianqin1109', '现注册/经营地址', 'address'),
    E('co_lilong_xy', 'addr_qianqin1109', '莆阳新城C区（同区）', 'address'),
    E('p_zheng_haisong', 'addr_jialong', '业务地址', 'address'),

    /* ---------- 电话/社交 ---------- */
    E('p_yang_jianxiang', 'tel_15160007071', '本人主用号', 'phone'),
    E('co_lilong', 'tel_15160007071', '总公司登记电话', 'phone'),
    E('p_zheng_haisong', 'tel_13860133293', '本人主用号', 'phone'),
    E('p_yang_jianxiang', 'tel_13860133293', '工商登记共用', 'phone'),
    E('co_yiyifeiyang', 'tel_13860133293', '登记电话', 'phone'),
    E('co_lilong_xy', 'tel_15160009071', '分公司登记电话（无数据）', 'phone'),

    /* ---------- 脏数据/同名干扰 ---------- */
    E('p_yang_1969', 'p_yang_jianxiang', '身份字段污染：查询库股东记录错挂此ID（官方股东为杨建芗本人）', 'identity', 'pending'),
    E('p_zheng_haikang', 'p_zheng_haisong', '同名不同人', 'identity'),
    E('p_zheng_longhai76', 'p_zheng_haisong', '同名不同人（健康证时间重叠易混淆）', 'identity'),
    E('p_yang_sanming', 'p_yang_jianxiang', '同名不同人', 'identity')
  ];

  return { clusters, nodes, edges };
})();
