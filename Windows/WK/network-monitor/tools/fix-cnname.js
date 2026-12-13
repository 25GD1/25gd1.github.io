// map.html：补回 CN_NAME 映射表（cnGeoRings 已存在）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('const CN_NAME')) { console.log('已存在'); process.exit(0); }
const anchor = 'function cnGeoRings(geo){';
const i = t.indexOf(anchor);
if (i < 0) { console.log('cnGeoRings 未找到'); process.exit(1); }
const CN = `const CN_NAME = { 'China':'中国', 'Japan':'日本', 'South Korea':'韩国', 'North Korea':'朝鲜', 'Mongolia':'蒙古', 'India':'印度', 'Russia':'俄罗斯', 'United States of America':'美国', 'Canada':'加拿大', 'Mexico':'墨西哥', 'Brazil':'巴西', 'Argentina':'阿根廷', 'Singapore':'新加坡', 'Indonesia':'印度尼西亚', 'Malaysia':'马来西亚', 'Thailand':'泰国', 'Vietnam':'越南', 'Philippines':'菲律宾', 'Australia':'澳大利亚', 'New Zealand':'新西兰', 'United Kingdom':'英国', 'France':'法国', 'Germany':'德国', 'Italy':'意大利', 'Spain':'西班牙', 'Netherlands':'荷兰', 'Saudi Arabia':'沙特阿拉伯', 'United Arab Emirates':'阿联酋', 'Turkey':'土耳其', 'Kazakhstan':'哈萨克斯坦', 'Pakistan':'巴基斯坦', 'Myanmar':'缅甸', 'Cambodia':'柬埔寨', 'Laos':'老挝', 'Bangladesh':'孟加拉国', 'Sri Lanka':'斯里兰卡', 'Nepal':'尼泊尔', 'Afghanistan':'阿富汗', 'Iran':'伊朗', 'Iraq':'伊拉克', 'Israel':'以色列', 'Egypt':'埃及', 'South Africa':'南非', 'Nigeria':'尼日利亚', 'Chile':'智利', 'Peru':'秘鲁', 'Colombia':'哥伦比亚', 'Venezuela':'委内瑞拉', 'Finland':'芬兰', 'Sweden':'瑞典', 'Norway':'挪威', 'Poland':'波兰', 'Ukraine':'乌克兰', 'Greenland':'格陵兰', 'Papua New Guinea':'巴布亚新几内亚', 'Taiwan':'台湾', 'Hong Kong':'香港', 'Macao':'澳门', 'Brunei':'文莱' };\n`;
t = t.slice(0, i) + CN + t.slice(i);
fs.writeFileSync(FILE, t);
console.log('CN_NAME 补回，长度', t.length);
