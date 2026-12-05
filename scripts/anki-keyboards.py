"""Original keyboard identification diagrams and cards, called by anki-content.py.
Uses Pillow from the repository's uv environment. No downloaded images.
"""
from pathlib import Path
from PIL import Image, ImageDraw

folder=ROOT/'content/anki'
white_classes=(0,2,4,5,7,9,11)
layouts=[(60,71),(53,76),(48,83)]
names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
flats={1:'D♭',3:'E♭',6:'G♭',8:'A♭',10:'B♭'}
locations={0:'Immediately left of a pair of black keys.',2:'Between the two black keys in a pair.',4:'Immediately right of a pair of black keys.',5:'Immediately left of a group of three black keys.',7:'Between the first and second black keys in a group of three.',9:'Between the second and third black keys in a group of three.',11:'Immediately right of a group of three black keys.',1:'Between C and D: right of C, left of D.',3:'Between D and E: right of D, left of E.',6:'Between F and G: the first black key in a group of three.',8:'Between G and A: the middle black key in a group of three.',10:'Between A and B: the last black key in a group of three.'}

def keyboard_image(first,last,target=None):
    whites=[n for n in range(first,last+1) if n%12 in white_classes]
    image=Image.new('RGB',(len(whites)*60+24,244),'white');draw=ImageDraw.Draw(image)
    for i,n in enumerate(whites):
        x=12+i*60
        draw.rounded_rectangle((x,12,x+59,230),radius=4,fill='#a8cd91' if n==target else 'white',outline='#34483d',width=2)
        if n==target:draw.ellipse((x+22,184,x+38,200),fill='#234d3c')
    for i,n in enumerate(whites):
        if n%12 not in (0,2,5,7,9) or n+1>last:continue
        x=12+(i+1)*60-19
        draw.rounded_rectangle((x,12,x+38,145),radius=3,fill='#a8cd91' if n+1==target else '#25372e',outline='#263d31',width=2)
        if n+1==target:draw.ellipse((x+11,107,x+27,123),fill='#234d3c')
    return image

for variant,(first,last) in enumerate(layouts,1):
    blank=f'migs-keyboard-layout-{variant}.png'
    keyboard_image(first,last).save(folder/'media'/blank)
    for pc,name in enumerate(names):
        target=(72 if variant==3 else 60)+pc
        slug=name.replace('♯','sharp').lower();id=f'keyboard-key-{slug}-{variant}'
        file=f'migs-{id}.png';keyboard_image(first,last,target).save(folder/'media'/file)
        question=f'<img class="notation keyboard-diagram" src="{file}" alt="Keyboard with one key highlighted">'
        empty=f'<img class="notation keyboard-diagram" src="{blank}" alt="Unlabelled keyboard">'
        lesson=1 if pc in (0,2,4) else 6 if pc in (5,7) else 7 if pc in (9,11) else 12
        answer=name+(f' or {flats[pc]}' if pc in flats else '')
        add(id,lesson,'Name the highlighted piano key. No octave number is needed.'+question,answer+'.',f'Find a <b>{name}</b> on this keyboard. Any octave is fine.'+empty,question+answer+'.',locations[pc],topic='keyboard-notes',reference='20' if pc in flats else '10')
        notes[-1]['keyboard']={'first':first,'last':last,'target':target,'pitchClass':pc}
        notes[-1]['reviewGroup']=f'keyboard-key-{slug}'
        variants=[name,name.replace('♯','#'),name.replace('♯',' sharp')]
        if pc in flats:variants += [flats[pc],flats[pc].replace('♭','b'),flats[pc].replace('♭',' flat')]
        notes[-1]['answerVariants']=list(dict.fromkeys(variants))
print('Built 36 keyboard examples and their reverse-location cards.')
