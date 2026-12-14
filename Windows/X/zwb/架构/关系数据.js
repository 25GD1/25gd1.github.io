/* 关系图谱数据 v1 —— 政和周氏家族（周式俊/叶信芳）业务网络
 * 用法：与 关系图谱.html 放在同一目录，用浏览器打开 HTML 即可。
 * 依据：政和线_周式俊家族业务档案_v6（2026-12-05）
 * 字段：nodes[{id,label,type,cluster,size,meta}]  edges[{s,t,label,type,conf}]
 * type: person/coop/company/address/household/phone/org/unknown
 * edge.type: family/marriage/household/coop/company/phone/address/identity/agency/business/unknown
 * conf: confirmed(已确认)/inferred(推断)/pending(待核)
 * 注：周文博（2010生）仅作关系锚点，本人数据未查询。
 */
window.GRAPH_DATA = (() => {
  const person = (id, label, cluster, meta = {}, size = 18) => ({ id, label, type: 'person', cluster, meta, size });
  const coop = (id, label, cluster, meta = {}, size = 20) => ({ id, label, type: 'coop', cluster, meta, size });
  const company = (id, label, cluster, meta = {}, size = 20) => ({ id, label, type: 'company', cluster, meta, size });
  const addr = (id, label, cluster, meta = {}, size = 12) => ({ id, label, type: 'address', cluster, meta, size });
  const hh = (id, label, cluster, meta = {}, size = 14) => ({ id, label, type: 'household', cluster, meta, size });
  const phone = (id, label, cluster, meta = {}, size = 12) => ({ id, label, type: 'phone', cluster, meta, size });
  const org = (id, label, cluster, meta = {}, size = 14) => ({ id, label, type: 'org', cluster, meta, size });
  const unknown = (id, label, cluster, meta = {}, size = 22) => ({ id, label, type: 'unknown', cluster, meta, size });
  const E = (s, t, label, type, conf = 'confirmed') => ({ s, t, label, type, conf });

  const clusters = [
    { id: 'core', name: '周式俊核心', color: '#e74c3c' },
    { id: 'yefamily', name: '叶家/关隶茶业', color: '#e67e22' },
    { id: 'blueshield', name: '蓝盾保安体系', color: '#3498db' },
    { id: 'chengxin', name: '诚鑫物业体系', color: '#16a085' },
    { id: 'newbiz', name: '云智传媒/武盾', color: '#9b59b6' },
    { id: 'finance', name: '代账/财务', color: '#d4a017' },
    { id: 'circle131', name: '13178171333圈', color: '#27ae60' },
    { id: 'wei', name: '魏家（亲属）', color: '#7f8c8d' },
    { id: 'other', name: '外围/待查', color: '#95a5a6' }
  ];

  const nodes = [
    /* ---------- 核心（夫妻店） ---------- */
    person('p_zhou_shijun', '周式俊', 'core', { idcard: '352129197302190017', phone: '15859937686 / 13850989660', qq: '914118467', email: '1357795071@qq.com(与魏重英共用)', wechat: '政和蓝盾（诚鑫苑物业）周式俊', addr: '胜利街圆井弄10号/13号', role: '家族实控人：蓝盾保安65%法人/董事经理；云智传媒100%；诚鑫系60%；武盾8%监事；2003年创立蓝盾。注：1357795071为共用邮箱/密码，非QQ号', basis: 'A｜证号在蓝盾/云智/诚鑫/武盾多主体持续一致；实控人身份由多份任职记录互证' }, 34),
    person('p_ye_xinfang', '叶信芳', 'core', { idcard: '350725198107240015', phone: '13860002286', qq: '47099182', wechat: '蓝盾-诚鑫苑（关隶）', addr: '城西中路33号；HJ76366462', role: '周式俊配偶（已确认）：蓝盾35%监事/工会负责人；诚鑫系40%法人；蓝盾劳务100%(注销)；关隶茶业60%；武盾政和分公司负责人(注销)', basis: 'A｜证号在蓝盾/诚鑫/关隶/劳务多主体持续一致；与周式俊配偶关系经企业股东结构互证' }, 30),
    person('p_zhou_guqin', '周谷沁', 'core', { phone: '13850989660', role: '周式俊之女：闽南理工学院在读（学号182045210）；无独立业务', note: '13850989660 为父亲家庭号（周式俊在用），非本人独立持有', basis: 'C｜无独立证件/账号记录，仅家庭号关联' }, 20),
    unknown('p_zhou_wenbo', '周文博', 'core', { glyph: '文', sub: '不查', role: '幼子（2010-08-04）；调查背景人物，本人数据全程未查询', note: '仅作关系锚点，不展开个人数据' }, 24),

    /* ---------- 叶家/关隶茶业 ---------- */
    person('p_ye_yanying', '叶燕英(1982)', 'yefamily', { idcard: '35072519820623004X', phone: '13860083862', wechat: '亦云茶业（政和特产）', addr: '城西中路33号；HJ76366462(与叶信芳同户)', role: '叶信芳同户姐妹（HJ76366462）；关隶茶业东门早市9号店经营人；另关联杭州富阳佳音艺术培训（角色待核）', basis: 'A｜证号+同户号 HJ76366462 与叶信芳一致，确认为同户亲属' }, 20),
    person('p_yang_huaming', '杨华铭', 'yefamily', { phone: '18105991522 / 13860083862', addr: '政和高速收费站三楼技术组', role: '疑叶燕英配偶【推断】；高速收费站职员+茶店', basis: 'C｜无证号，仅与叶燕英共号+收费站职务；配偶关系为推断' }, 16),
    company('co_guanli_tea', '政和县关隶茶业有限公司', 'yefamily', { code: '91350725694394349J', role: '叶信芳60%/3万+执行董事；门店=东门早市9号店' }, 20),
    company('co_xinfang_shop', '政和县信芳农产品经营部', 'yefamily', { code: '92350725MA30AK3HXD', role: '叶信芳个体；东门早市市场9号店' }, 14),
    addr('addr_dongmen9', '东门早市市场9号店', 'yefamily', { role: '关隶茶业/信芳农产品门店' }, 11),

    /* ---------- 蓝盾保安体系 ---------- */
    company('co_laodun', '政和蓝盾保安服务有限公司', 'blueshield', { code: '91350725754956631U', founded: '2003-10-09', capital: '200万(实缴100万·爱企查核名)', addr: '熊山为民路14号三楼', role: '周式俊65%+董事经理；叶信芳35%+监事；出资额两源冲突：爱企查口径130万/70万，查询库口径650万/350万；参保201人；A级纳税人；曾用名政和县蓝盾保安服务公司' }, 30),
    company('co_laodun_nc', '蓝盾保安南昌分公司', 'blueshield', { founded: '2020-09-16', addr: '南昌青云谱井冈山大道928号', role: '负责人傅园园【无线索】；注册电话13758589654=浙江绍兴骆家(过期)' }, 14),
    company('co_laodun_sx', '蓝盾保安松溪分公司', 'blueshield', { code: '未采集', founded: '2018-08-09', addr: '松溪县松源街道工农东路286号', role: '负责人陈尚乾；财务范泽栏；自身风险1条。注：91350724MA3203109B 系范泽栏任财务负责人的松溪主体（名称待核，不能排除即本分公司），需核名后回填，见档案§12.5' }, 16),
    org('org_laodun_union', '蓝盾保安工会委员会', 'blueshield', { founded: '2021-03-18', addr: '为民路14号3楼', role: '负责人叶信芳' }, 12),
    company('co_laodun_px', '政和蓝盾保安培训有限公司', 'blueshield', { code: '91350725MA2YEC0J6W', founded: '2017-07-20', capital: '30万', addr: '熊山为民路12号', role: '蓝盾保安75%/22.5万（爱企查口径）；周式俊25%/7.5万（证号匹配）+法人；傅明珠财务负责人' }, 18),
    company('co_laodun_pw', '福建蓝盾劳务服务有限公司', 'blueshield', { code: '91350725MA8RE7LR6R', founded: '2021-02-02', capital: '1000万(认缴)', status: '注销', addr: '为民路14号301室', role: '叶信芳100%+执行董事+财务；周式俊监事' }, 14),
    person('p_chen_shangqian', '陈尚乾', 'blueshield', { role: '蓝盾松溪分公司负责人【待查ID】', basis: 'C｜仅一份分公司负责人记录，无证号无地址，身份未锁定' }, 12),
    person('p_fan_zelan', '范泽栏', 'blueshield', { idcard: '350724198703261529', phone: '18065777962', wechat: '兰兰', addr: '松溪县工农东路286号/河东乡159号', role: '松溪分公司财务负责人；松溪本地', basis: 'A｜证号一致+松溪本地地址，分公司财务负责人身份自洽' }, 14),
    person('p_fu_yuanyuan', '傅园园', 'blueshield', { role: '南昌分公司负责人【无线索】', basis: 'C｜仅分公司负责人姓名，无证号无任何交叉记录' }, 10),
    addr('addr_weimin14', '熊山为民路14号三楼', 'blueshield', { role: '蓝盾保安/工会/劳务/武盾政和分公司同址' }, 12),

    /* ---------- 诚鑫物业体系 ---------- */
    company('co_chengxin', '政和县诚鑫物业管理有限公司', 'chengxin', { code: '9135072533749793XX', founded: '2015-04-02', capital: '200万', addr: '为民路12号', role: '周式俊60%/120万+监事；叶信芳40%/80万+法人+执行董事兼总经理；A级纳税人；2处分支机构' }, 24),
    company('co_chengxinyuan', '福建诚鑫苑物业管理有限公司', 'chengxin', { code: '91350102MA32TARU7A', aka: '诚鑫苑·福州鼓楼', founded: '2019-05-17', capital: '5万', addr: '福州鼓楼东街59号三山大厦（现龙盛大厦）北楼7层05室', role: '周式俊60%/3万+监事；叶信芳40%/2万+法人+董事兼财务负责人；曾列入经营异常；疑似实控周**；5万壳特征' }, 20),
    company('co_chengxin_xc', '诚鑫物业熊城分公司', 'chengxin', { code: '91350725MA8UL68F3E', founded: '2022-02-18', status: '注销', addr: '南大街86号', role: '负责人许绍兵【待查】；财务郑高联' }, 12),
    person('p_xu_shaobing', '许绍兵', 'chengxin', { role: '诚鑫物业熊城分公司负责人【待查】', basis: 'C｜仅分公司负责人姓名，无证号无任何交叉记录' }, 10),
    addr('addr_weimin12', '为民路12号', 'chengxin', { role: '诚鑫物业/蓝盾培训' }, 10),
    addr('addr_sanshan', '福州鼓楼三山大厦', 'chengxin', { role: '诚鑫苑鼓楼注册地址(写字楼工位)' }, 10),

    /* ---------- 云智传媒/武盾 ---------- */
    company('co_yunzhi', '南平云智传媒有限公司', 'newbiz', { code: '91350725MACDCXUR81', founded: '2023-04-07', capital: '600万', addr: '城西中路86号1幢1单元1902室(住宅)', role: '周式俊100%/600万+执行董事兼总经理+财务负责人；注册电话=15859937686本人号；2023新异动' }, 22),
    company('co_wudun', '福建武盾保安有限公司', 'newbiz', { code: '91350203MA32XGEFXR', founded: '2019-06-11', capital: '1000万', addr: '厦门思明前埔东路555号1017单元；1处分支机构', role: '陈义贵86%/860万+经理（真老板）；周式俊8%/80万+监事（2022-07-28由执行董事转监事）；陈志华6%/60万+执行董事+挂名法人；A级纳税人。注：三条比例记录身份证字段均为脏数据，经各人在本企业任职记录互证，属高置信推断' }, 24),
    company('co_wudun_zh', '武盾保安政和分公司', 'newbiz', { code: '91350725MA8UL2068A', founded: '2022-02-17', status: '注销', addr: '为民路14号3楼(蓝盾同址)', role: '负责人叶信芳；财务郑高联——周家体系延伸' }, 14),
    person('p_chen_yigui', '陈义贵', 'newbiz', { idcard: '352129197112290017', addr: '厦门思明禾祥西路585号1705室', role: '武盾真老板86%/860万+经理（比例记录ID字段为脏数据，经"经理"任职记录互证）；政和籍', basis: 'A｜86%股权与经理任职两处互证；比例记录ID字段为脏数据，但姓名+厦门地址跨两条一致' }, 18),
    person('p_chen_zhihua', '陈志华', 'newbiz', { idcard: '350725199112180031', phone: '17759928663', addr: '广州白云/湖州吴兴/厦门思明', role: '武盾6%/60万+执行董事+挂名法人；1991年生年轻挂名者', note: '17759928663 为武盾企业注册电话，同号见周式俊/陈义贵/陈智强，非本人专属', basis: 'A｜证号+6%股权+执行董事同记录' }, 14),

    /* ---------- 代账/财务 ---------- */
    person('p_fu_mingzhu', '傅明珠', 'finance', { idcard: '350725196612160025', phone: '13950605819', qq: '744427924(fmz819)', wechat: '心存梦想', addr: '恒益商贸绿岛花园/政和县经济信息局中元路90号', role: '职业代账：蓝盾培训+创艺竹业财务负责人；1966年生', basis: 'A｜证号+QQ+微信+地址四项自洽；职业代账身份由两家客户互证' }, 18),
    person('p_zheng_gaolian', '郑高联', 'finance', { idcard: '352129196603180061', phone: '15892192145', qq: '2740817503', wechat: '高联', addr: '西门为民路3号林产品贸易公司', role: '职业代账：武盾政和分公司+诚鑫熊城分公司财务负责人；1966年生', basis: 'A｜证号+QQ+微信自洽；两家分公司财务负责人互证' }, 18),
    company('co_chuangyi', '政和县创艺竹业有限公司', 'finance', { code: '91350725MA3468NG86', founded: '2016-03-03', capital: '100万', addr: '铁山工业园区', role: '法人杨素锦；傅明珠财务负责人——代账客户样本' }, 14),

    /* ---------- 13178171333生态圈 ---------- */
    phone('tel_13178171333', '13178171333', 'circle131', { role: '共享号（证号匹配实主=曹理丹）：另挂周式俊/叶信芳诚鑫股权记录（0.6/0.4）、甘明华/吴生辉/范贵炜/叶甜华股东群' }, 14),
    person('p_cao_lidan', '曹理丹', 'circle131', { idcard: '352129197608060020', phone: '13178171333', qq: '411013059（13178171333关联QQ）', addr: '卢厝坑弄23号；闽侯南屿龙旺康桥丹堤67-1602', role: '诚鑫广告100%/200万+法人+执行董事+经理+财务负责人——与周家共用"诚鑫"品牌，疑姻亲/世交【待核】', basis: 'A｜证号+13178171333+100%股权+卢厝坑弄23号注册地址四项自洽' }, 18),
    company('co_chengxin_ad', '政和县诚鑫广告有限公司', 'circle131', { code: '91350725MA2XNRDR3X', founded: '2016-09-21', capital: '200万', addr: '卢厝坑弄23号', role: '曹理丹100%/200万+执行董事+经理+财务负责人；监事陈建华（35212819740407001X，松溪工农东路53号401室）' }, 16),
    person('p_gan_minghua', '甘明华', 'circle131', { idcard: '352129196506192036', addr: '铁山镇凤林村138号；HJ76359855(同户甘亮)', role: '腾宇贸易25%/25万+监事；另持91350725MA2Y6FAJ47 80%/400万、913507253992138595 100%', basis: 'A｜证号+同户号 HJ76359855；腾宇25%与另两家主体互证' }, 12),
    person('p_wu_shenghui', '吴生辉', 'circle131', { idcard: '350725197602224018', addr: '水南东路2号', role: '腾宇贸易25%/25万', basis: 'A｜证号+水南东路2号；仅腾宇一处股权' }, 12),
    person('p_fan_guiwei', '范贵炜', 'circle131', { idcard: '350725198812310031', addr: '西大街8号1幢404室', role: '腾宇贸易15%/15万', basis: 'A*｜仅腾宇15%一条带证号记录，单点印证' }, 10),
    person('p_ye_tianhua', '叶甜华', 'circle131', { idcard: '352129197712132514', addr: '外屯乡外屯村古元6号', role: '腾宇贸易35%/35万+法人；另持913507256943997640（0%+监事）；3起诉讼(买卖合同/民间借贷执行/追索劳动报酬)——失信风险', basis: 'A｜证号+腾宇35%法人+3起诉讼记录，多处一致' }, 14),
    company('co_tengyu', '政和县腾宇贸易有限公司', 'circle131', { code: '91350725337586545H', founded: '2015-05-08', capital: '100万', addr: '朝阳路8号胜地心苑A3-535', role: '叶甜华法人；经营异常+司法案件4条；家居日用品+进出口' }, 14),

    /* ---------- 魏家（亲属） ---------- */
    person('p_wei_zhongying', '魏重英(1977)', 'wei', { idcard: '352129197706190021', phone: '13850989660', email: '1357795071@qq.com(与周式俊共用)', qq: '976127724', role: '周家亲属：共用周式俊注册邮箱/密码；无企业/无婚姻记录；非配偶(叶信芳已确认)', basis: 'A｜证号一致；与周式俊共用邮箱/密码属实，但"亲属"关系无户籍佐证' }, 16),
    person('p_wei_songxian', '魏松仙', 'wei', { idcard: '350725196109150049', phone: '13055491358', addr: '胜利街317号南凤楼1-702(与周家同街)', role: '疑魏重英母亲【推断】；无户籍/婚姻记录', note: '19000373738 为40+人共享号，不作本人号', basis: 'A｜证号一致；13055491358 为本人专用号' }, 14),

    /* ---------- 电话节点 ---------- */
    phone('tel_15859937686', '15859937686', 'core', { role: '周式俊本人主号（证号匹配）；云智传媒注册电话；记录20同号异名=周谷沁' }, 14),
    phone('tel_13850989660', '13850989660', 'core', { role: '家庭号：周式俊(证号匹配)+魏重英(证号匹配)+周谷沁(学籍)；另有刘淳/岑新等共享噪声' }, 12),
    phone('tel_13860002286', '13860002286', 'core', { role: '叶信芳本人号（证号匹配）；诚鑫苑/诚鑫物业登记电话' }, 12),
    phone('tel_13950605819', '13950605819', 'finance', { role: '傅明珠本人号（证号匹配）；蓝盾/诚鑫系登记电话，7-8家同号（爱企查口径）' }, 12),
    phone('tel_15892192145', '15892192145', 'finance', { role: '郑高联本人号（证号匹配）；蓝盾培训登记电话；同号李凡(1996)为次注册人' }, 10),
    phone('tel_13860083862', '13860083862', 'yefamily', { role: '叶燕英/杨华铭共号（夫妻店）；关隶茶业9号店登记' }, 10),
    phone('tel_18065777962', '18065777962', 'blueshield', { role: '范泽栏本人号（证号匹配）；松溪分公司登记电话（爱企查口径）' }, 10),
    phone('tel_17759928663', '17759928663', 'newbiz', { role: '武盾保安注册电话（企业登记号）：同号见周式俊/陈义贵/陈志华/陈智强，非某人专属，勿作个人号' }, 10),

    /* ---------- 地址/户籍 ---------- */
    addr('addr_yuanjing', '胜利街圆井弄10号/13号', 'core', { role: '周式俊登记地址(一家两址写法)' }, 12),
    addr('addr_chengxi33', '城西中路33号', 'core', { role: '叶信芳住址；HJ76366462' }, 12),
    addr('addr_chengxi86', '城西中路86号1902室', 'newbiz', { role: '云智传媒注册地址(住宅)' }, 10),
    addr('addr_shengli317', '胜利街317号南凤楼', 'wei', { role: '魏松仙地址；与周家同街' }, 10),
    addr('addr_lucuo', '卢厝坑弄23号', 'circle131', { role: '曹理丹/诚鑫广告' }, 10),
    addr('addr_xiamen', '厦门思明前埔东路555号', 'newbiz', { role: '武盾注册地址' }, 10),
    hh('hj76366462', 'HJ76366462', 'core', { addr: '城西中路33号', role: '户籍成员：叶信芳、叶燕英' }, 14)
  ];

  const edges = [
    /* ---------- 核心家庭（亲属链：以周文博为基准计算称谓） ---------- */
    E('p_zhou_shijun', 'p_ye_xinfang', '夫妻（已确认）', 'marriage'),
    E('p_zhou_shijun', 'p_zhou_guqin', '父女（学籍实锤）', 'family'),
    E('p_zhou_shijun', 'p_zhou_wenbo', '父子', 'family', 'pending'),
    E('p_ye_xinfang', 'p_zhou_wenbo', '母子【推断】', 'family', 'inferred'),
    E('p_ye_xinfang', 'p_zhou_guqin', '母女【推断】', 'family', 'inferred'),
    E('p_zhou_guqin', 'p_zhou_wenbo', '姐弟【推断】', 'family', 'inferred'),
    E('p_ye_xinfang', 'p_ye_yanying', '姐妹（同户HJ76366462）→叶燕英=周文博姨妈', 'family'),
    E('p_ye_yanying', 'p_zhou_wenbo', '姨妈-外甥【推断】', 'family', 'inferred'),
    E('p_ye_yanying', 'p_yang_huaming', '夫妻【推断】→杨华铭=周文博姨父', 'marriage', 'inferred'),
    E('p_yang_huaming', 'p_zhou_wenbo', '姨父-外甥【推断】', 'family', 'inferred'),
    E('p_wei_zhongying', 'p_wei_songxian', '母女？【推断】', 'family', 'inferred'),
    E('p_wei_zhongying', 'p_zhou_shijun', '共用家庭邮箱/密码1357795071（亲属·称谓未定）', 'family', 'inferred'),

    /* ---------- 户籍/地址 ---------- */
    E('p_ye_xinfang', 'hj76366462', '户籍成员', 'household'),
    E('p_ye_yanying', 'hj76366462', '户籍成员', 'household'),
    E('hj76366462', 'addr_chengxi33', '位于', 'address'),
    E('p_zhou_shijun', 'addr_yuanjing', '登记地址', 'address'),
    E('p_ye_xinfang', 'addr_chengxi33', '住址', 'address'),
    E('p_wei_songxian', 'addr_shengli317', '地址', 'address'),
    E('p_cao_lidan', 'addr_lucuo', '地址', 'address'),
    E('co_chengxin_ad', 'addr_lucuo', '注册地址', 'address'),
    E('co_yunzhi', 'addr_chengxi86', '注册地址(住宅)', 'address'),
    E('co_wudun', 'addr_xiamen', '注册地址', 'address'),
    E('co_chengxinyuan', 'addr_sanshan', '注册地址', 'address'),
    E('co_laodun', 'addr_weimin14', '注册地址', 'address'),
    E('org_laodun_union', 'addr_weimin14', '地址', 'address'),
    E('co_laodun_pw', 'addr_weimin14', '地址', 'address'),
    E('co_wudun_zh', 'addr_weimin14', '地址(蓝盾同址)', 'address'),
    E('co_chengxin', 'addr_weimin12', '注册地址', 'address'),
    E('co_laodun_px', 'addr_weimin12', '注册地址', 'address'),
    E('co_guanli_tea', 'addr_dongmen9', '门店', 'address'),
    E('co_xinfang_shop', 'addr_dongmen9', '门店', 'address'),
    E('p_ye_yanying', 'addr_dongmen9', '经营人', 'address'),
    E('p_yang_huaming', 'addr_dongmen9', '经营人', 'address'),
    E('p_fan_zelan', 'co_laodun_sx', '财务负责人（疑：其财务任职主体为91350724MA3203109B）', 'company', 'inferred'),
    E('p_chen_shangqian', 'co_laodun_sx', '负责人', 'company', 'pending'),
    E('p_fu_yuanyuan', 'co_laodun_nc', '负责人', 'company', 'pending'),
    E('p_xu_shaobing', 'co_chengxin_xc', '负责人', 'company', 'pending'),
    E('p_zheng_gaolian', 'co_chengxin_xc', '财务负责人', 'company'),

    /* ---------- 蓝盾体系 ---------- */
    E('p_zhou_shijun', 'co_laodun', '65%+董事经理+法人（出资额130万爱企查/650万查询库）', 'company'),
    E('p_ye_xinfang', 'co_laodun', '35%+监事（70万爱企查/350万查询库）', 'company'),
    E('co_laodun', 'co_laodun_px', '75%/22.5万控股', 'company'),
    E('p_zhou_shijun', 'co_laodun_px', '25%+法人', 'company'),
    E('p_ye_xinfang', 'co_laodun_px', '监事', 'company'),
    E('p_ye_xinfang', 'org_laodun_union', '工会负责人', 'company'),
    E('p_ye_xinfang', 'co_laodun_pw', '100%+执行董事+财务(注销)', 'company'),
    E('p_zhou_shijun', 'co_laodun_pw', '监事(注销)', 'company'),
    E('p_fu_mingzhu', 'co_laodun_px', '财务负责人(代账)', 'company'),

    /* ---------- 诚鑫体系 ---------- */
    E('p_zhou_shijun', 'co_chengxin', '60%/120万+监事', 'company'),
    E('p_ye_xinfang', 'co_chengxin', '40%/80万+法人+执行董事兼总经理', 'company'),
    E('p_zhou_shijun', 'co_chengxinyuan', '60%/3万+监事', 'company'),
    E('p_ye_xinfang', 'co_chengxinyuan', '40%/2万+法人+董事', 'company'),

    /* ---------- 云智/武盾 ---------- */
    E('p_zhou_shijun', 'co_yunzhi', '100%/600万+三职独兼', 'company'),
    E('p_chen_yigui', 'co_wudun', '86%/860万+经理(真老板)', 'company'),
    E('p_zhou_shijun', 'co_wudun', '8%/80万+监事(参股)', 'company'),
    E('p_chen_zhihua', 'co_wudun', '6%/60万+执行董事+法人(挂名)', 'company'),
    E('p_ye_xinfang', 'co_wudun_zh', '负责人(注销)', 'company'),
    E('p_zheng_gaolian', 'co_wudun_zh', '财务负责人(注销)', 'company'),

    /* ---------- 叶家生意 ---------- */
    E('p_ye_xinfang', 'co_guanli_tea', '60%/3万+执行董事', 'company'),
    E('p_ye_xinfang', 'co_xinfang_shop', '个体经营', 'company'),

    /* ---------- 电话/关联账号 ---------- */
    E('p_zhou_shijun', 'tel_15859937686', '本人主号', 'phone'),
    E('co_yunzhi', 'tel_15859937686', '注册电话', 'phone'),
    E('p_zhou_shijun', 'tel_13850989660', '家庭号', 'phone'),
    E('p_wei_zhongying', 'tel_13850989660', '共用', 'phone'),
    E('p_zhou_guqin', 'tel_13850989660', '学籍号', 'phone'),
    E('p_ye_xinfang', 'tel_13860002286', '本人主号', 'phone'),
    E('p_fu_mingzhu', 'tel_13950605819', '本人号', 'phone'),
    E('co_laodun', 'tel_13950605819', '注册电话', 'phone'),
    E('co_chengxin', 'tel_13950605819', '注册电话', 'phone'),
    E('p_zheng_gaolian', 'tel_15892192145', '本人号', 'phone'),
    E('co_laodun_px', 'tel_15892192145', '注册电话', 'phone'),
    E('p_ye_yanying', 'tel_13860083862', '本人号', 'phone'),
    E('p_yang_huaming', 'tel_13860083862', '共号', 'phone'),
    E('p_fan_zelan', 'tel_18065777962', '本人号', 'phone'),
    E('co_laodun_sx', 'tel_18065777962', '注册电话', 'phone'),
    E('p_chen_zhihua', 'tel_17759928663', '名下记录（企业注册号）', 'phone'),
    E('co_wudun', 'tel_17759928663', '注册电话', 'phone'),
    E('co_chengxinyuan', 'tel_13860002286', '登记电话（叶信芳本人号·爱企查口径）', 'phone'),
    E('co_chengxin_xc', 'tel_13950605819', '登记电话（傅明珠号·爱企查口径）', 'phone'),
    E('p_cao_lidan', 'tel_13178171333', '实主', 'phone'),
    E('p_gan_minghua', 'tel_13178171333', '共享', 'phone'),
    E('p_wu_shenghui', 'tel_13178171333', '共享', 'phone'),
    E('p_fan_guiwei', 'tel_13178171333', '共享', 'phone'),
    E('p_ye_tianhua', 'tel_13178171333', '共享', 'phone'),
    E('p_zhou_shijun', 'tel_13178171333', '诚鑫60%记录挂此号(污染)', 'phone', 'pending'),
    E('p_ye_xinfang', 'tel_13178171333', '诚鑫40%记录挂此号(污染)', 'phone', 'pending'),

    /* ---------- 13178171333圈 ---------- */
    E('p_cao_lidan', 'co_chengxin_ad', '100%/200万+法人+执行董事+经理', 'company'),
    E('p_ye_tianhua', 'co_tengyu', '35%+法人', 'company'),
    E('p_gan_minghua', 'co_tengyu', '25%+监事', 'company'),
    E('p_wu_shenghui', 'co_tengyu', '25%', 'company'),
    E('p_fan_guiwei', 'co_tengyu', '15%', 'company'),
    E('p_fu_mingzhu', 'co_chuangyi', '财务负责人(代账)', 'company'),

    /* ---------- 同号异名/共号（分析线） ---------- */
    E('p_ye_yanying', 'p_yang_huaming', '共号13860083862(夫妻店)', 'identity', 'inferred'),
    E('p_zhou_shijun', 'p_wei_zhongying', '共用邮箱/密码1357795071（非QQ号；配偶已证伪）', 'identity'),
    E('p_zhou_guqin', 'p_wei_zhongying', '同号13850989660', 'identity'),
    E('p_zhou_shijun', 'p_zhou_guqin', '同号(父女)', 'identity', 'inferred'),

    /* ---------- 业务联动 ---------- */
    E('co_laodun', 'co_laodun_px', '母子公司', 'business'),
    E('co_chengxin', 'co_chengxin_xc', '分公司(注销)', 'business'),
    E('co_wudun', 'co_wudun_zh', '分公司(注销)', 'business'),
    E('co_chengxin', 'co_chengxin_ad', '同"诚鑫"品牌【推断】', 'business', 'inferred'),
    E('p_zhou_shijun', 'p_chen_yigui', '武盾合伙(8/86)', 'business', 'inferred')
  ];

  return { clusters, nodes, edges };
})();
