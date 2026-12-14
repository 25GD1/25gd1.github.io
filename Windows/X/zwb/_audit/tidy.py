# -*- coding: utf-8 -*-
"""清理 basis 插入造成的 " ' , basis" 多余空格。"""
import os
JS = r'C:\Users\21305\Desktop\X\zwb\架构\关系数据.js'
s = open(JS, encoding='utf-8').read()
n1 = s.count("' , basis:")
s = s.replace("' , basis:", "', basis:")
n2 = s.count(") , basis:")
s = s.replace(") , basis:", "), basis:")
open(JS, 'w', encoding='utf-8').write(s)
print('fixed', n1, n2)
