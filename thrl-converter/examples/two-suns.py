# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Writes two-suns.thrl: a hand-made THRL 1 light for Twin Arc Infinity. Run from the project folder."""
NIGHT, WARM, COOL, GOLD, PINK = '"#3a24c0"', '"#ff7a1a"', '"#12c8d8"', '"#ffb347"', '"#ff5fc8"'
W = '"#ffffff"'
show = f'''
# Night comes up. The ball lights its first two spots on the rim.
0,all,{NIGHT},0,0
0,all,null,45,20
22,36,{W},100,0
22,36,{WARM},90,60
61,22,{W},100,0
61,22,{COOL},90,60
# Two suns grow there, one for each arc.
100,34-38,{WARM},90,120
140,20-24,{COOL},90,120
# They follow the arcs toward each other: light ahead, night behind.
300,32-33,{WARM},90,200
300,37-38,{NIGHT},45,200
340,25-26,{COOL},90,200
340,20-21,{NIGHT},45,200
650,30-31,{WARM},90,200
650,35-36,{NIGHT},45,200
690,27-28,{COOL},90,200
690,22-23,{NIGHT},45,200
1000,29,{PINK},100,200
# The rest of the ring holds its breath, then the arcs meet at LED 29.
1200,35-23,null,12,120
1324,24-34,{W},100,0
1324,27-31,{WARM},90,150
1324,24-26 32-34,{NIGHT},45,150
1324,35-23,null,45,150
# One arc jumps to the far side.
1356,7,{W},100,0
1356,5-9,{COOL},90,100
# They travel again, and the night behind them turns to wine.
1500,10-26,"#b01c70",null,400
1650,2-4,{COOL},90,250
1650,8-9,{NIGHT},45,250
1650,32-34,{WARM},90,250
1650,27-29,{NIGHT},45,250
2050,42-1,{COOL},90,250
2050,5-7,{NIGHT},45,250
2050,35-36,{WARM},90,250
2050,30-32,{NIGHT},45,250
2480,40-41,{COOL},90,250
2480,1-4,{NIGHT},45,250
2480,37-38,{WARM},90,250
2480,33-34,{NIGHT},45,250
2900,39,{PINK},100,200
# Quiet again, and they meet at LED 39.
3080,0-35,null,12,104
3184,36-42,{W},100,0
3184,36-42,{GOLD},90,150
3184,0-35,"#1650d0",45,150
3216,18,{W},100,0
3216,16-20,{COOL},90,100
3380,21-23,{COOL},90,150
3380,33-35,{GOLD},90,150
# Dawn, all the way round, as the last lines are drawn.
3560,all,"#ffd9a0",75,175
'''.strip().split('\n')
pts = [l.strip() for l in open('test/fixtures/twin-arc-infinity.thr') if l.strip() and l[0] != '#']
rows = [r for r in show if r[0] != '#']
head = ['#@ thrl: 1', '#@ title: Two suns on Twin Arc Infinity', '#@ table: oasis-mini', '#@ leds: 43', f'#@ points: {len(pts)}', f'#@ light[{len(rows)}]{{point,leds,color,level,fade}}:']
open('examples/two-suns.thrl', 'w').write('\n'.join(head + [r if r[0] == '#' else '#@   ' + r for r in show] + pts) + '\n')
