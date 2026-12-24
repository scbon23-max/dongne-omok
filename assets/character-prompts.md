# 게임방 캐릭터 원본 제작 기록

내장 이미지 생성 도구로 투명 PNG를 만든 뒤, 게임에 들어가는 파일은 투명 여백이 같은 정사각형 칸으로 묶어 WebP로 저장했다.

| 용도 | 배포용 파일 | 구성 |
| --- | --- | --- |
| 오목 | [rank-omok.webp](rank-omok.webp) | 5열 4행 · 바둑돌 20종 |
| 알까기 | [rank-alk.webp](rank-alk.webp) | 5열 4행 · 운동하는 바둑돌 20종 |
| 홀덤 | [rank-holdem.webp](rank-holdem.webp) | 5열 4행 · 사람 20종 |
| 동물팡 | [friends.webp](../animal-pang/friends.webp) | 7열 4행 · 위 두 줄 기본, 아래 두 줄 터짐 |
| 동물팡 레서판다 | [red-panda.webp](../animal-pang/red-panda.webp) | 2열 1행 · 왼쪽 기본, 오른쪽 터짐 |

동물팡의 기존 6종은 `animals.webp`, `frog.webp`, `reactions.webp`를 계속 사용한다. 신규 동물은 여우, 돼지, 거북이, 펭귄, 사자, 양, 코알라, 곰, 레서판다, 공룡, 고래, 기린, 강아지, 물범 순이다. 두 표정의 열 위치는 같다. `animal-pang/core.js`의 `dailyPets`가 서버의 한국 날짜로 여섯 칸에 표시할 종을 정한다. 기존 판 계산과 점수 기록에는 여섯 가지 타일 번호를 그대로 쓴다.

## 랭킹 이미지 프롬프트

참조한 파일은 [동물팡 기본 표정](../animal-pang/animals.webp)과 [대기실 아이콘](lobby-toys.webp)이다. 공통 문단 뒤에 아래 게임별 문단을 하나씩 붙여 생성했다.

Use case: stylized-concept. Asset type: ONE professionally aligned 5-by-4 transparent PNG sprite atlas for a Korean neighborhood game leaderboard. Make a LANDSCAPE 5:4 image. Exact rigid grid of FIVE columns across and FOUR rows down, twenty separate head avatars total. Each in its own equal SQUARE tile occupying 78 percent of that tile, perfectly centered with empty transparent gutters on all four sides. No touching, no cropping. Centers at x=10%,30%,50%,70%,90% by y=12.5%,37.5%,62.5%,87.5%. No tile backgrounds, no circles around them, no outlines, no titles, no text, no numbers, no floor shadows, no stickers, no watermark, no detached objects. All heads must have perfectly transparent background.
Use the two references as a STYLE guide only. Match the premium Korean mobile game's soft round 3D squishy mochi figurine faces, velvety matte felt, cute huge dark brown glossy eyes with clean catchlights, tiny happy mouths, round pink blush, pastel vibrant colors, tactile softly diffused light. Faces fill the icon. Simple readable silhouettes even at 40 px, one coherent team, charming varied expressions, a unique signature color for each. No bodies or hands. Follow NEW layout of 5 columns by 4 rows, NOT the layout of the reference.

### 오목

GOMOKU. Twenty adorable Go stone heads! Each is a single smooth, thick, slightly flattened round charcoal navy or milky white go stone as in the top middle of reference 2. Alternate dark and light in a checker pattern. They are playful thinkers in a strategy club. One distinct head accessory per stone and unique gentle expressions. Make exactly these five per row, left to right:
Row one: dark in red beret, white in turquoise round spectacles, dark in lemon bucket hat, white with coral bow, dark with green sprout.
Row two: white in detective cap, dark in teal headphones, white in tiny blue graduation cap, dark in pink flower headband, white in brown cowboy hat.
Row three: dark with tiny gold crown, white in lavender knit hat, dark in orange round glasses, white in green frog cap, dark with cream cat ears.
Row four: white in blue sailor cap, dark with heart hair clip, white with golden star glasses, dark with yellow scarf, white with peach hair bun. No human faces. Make them all cute and varied like the reference.

### 알까기

FLICKING STONES. Team of twenty sporty Go stone heads. Each is a single rounded plump dark charcoal blue or milky white Go stone as in top middle of reference 2, no animal or human faces. Alternate light and dark checkerboard. They are little athletes with competitive, playful or laughing expressions and bold colorful sports accessories. Exactly these five per row:
Row one: white with orange tied karate headband, dark wearing yellow goggles, white in green tennis visor, dark with blue backwards baseball cap, white in pink bicycle helmet.
Row two: dark with mint-and-white striped sweatband, white with fiery red racing helmet, dark with sky diving goggles, white with orange star cheek patch and purple eye paint, dark in cream rugby helmet.
Row three: white in teal swim cap, dark in coral visor, white with navy ski goggles, dark with red mohawk, white in orange baseball cap.
Row four: dark in yellow skate helmet, white with rainbow athletic headband, dark with pink wraparound shades, white with little teal winged helmet, dark in violet boxer headgear. Keep simple bold and cute.

### 홀덤

HOLD'EM PLAYERS. Twenty original adult human cartoon HEAD portraits, all front-facing smiling, a diverse mix of men and women, adults of different ages and skin tones from light to deep brown. Entire heads with hair visible, chubby round cheeks, big cute eyes, friendly expressions and playful poker-night themed accessories like one small heart, diamond, spade or club stitched on a hat. No realistic human faces, no bodies, no celebrity likeness. Match the soft 3D look of the first reference very closely. Exactly five heads per row:
Row one: woman with black bob and red heart clip, man with brown quiff and round glasses, older silver-haired woman with peach cat-eye glasses, black man with short curls and goatee, woman with purple twin buns.
Row two: black-haired man with a green dealer visor, curly copper haired woman, elderly brown man with white mustache and black bowler hat, brown woman with braids and pink headband, man with blue tousled hair.
Row three: blonde woman with red beret, mature man with brown beard and amber shades, dark-haired woman with short bangs and blue hair bow, dark skinned man in cream fedora, light brown woman with round halo curls and gold hoops.
Row four: older man with silver hair and glasses, teal haired woman winking, man with purple baseball cap, dark-skinned woman with short side swept hair and red heart earrings, young adult man with short black hair and orange headphones.

## 동물팡 이미지 프롬프트

참조한 파일은 [동물팡 기본 표정](../animal-pang/animals.webp)과 [터지는 표정](../animal-pang/reactions.webp)이다.

### 여우부터 곰까지 8종

Use case: stylized-concept. Asset type: transparent PNG sprite sheet of adorable animal HEADS for the same Korean matching puzzle game as the references. Reference 1 is the style of ordinary animal heads, 2 shows their reactions when matched. Match those existing materials, silhouette, scale, expression, soft squishy 3D velvety mochi toy modeling, simple bold colors, soft front lighting, huge glossy warm brown eyes, bright smiles, round pink cheeks. Faces front on only. Use the NEW layout. FOUR ROWS down equally spaced. Each head CENTERED in an equally sized square grid cell, occupying 78% of the square. Large completely transparent clear gaps surround every head on all sides. Every head separate, whole, no overlap, no outlines, no ground shadow, no frames, no tile backgrounds, no text, no numbering, no body, no neck, no extra objects. No clipping. Exactly the same animals in row two as row one, and row four as row three, but reacting JOYFULLY opening mouth and changing eyes to squeezed chevron eyes, winking or starry eyes, with same head shape, colors and features for each pair. Rows 1 and 3 have both shiny eyes OPEN, regular happy faces. SQUARE. FOUR COLUMNS across by FOUR ROWS down. Exactly 16 heads. Row 1 from left to right: a bright orange fox with pointed ears and white cheeks; a rosy pink pig with a wide oval snout; a turquoise mint green round sea turtle with a hexagonal spot centered on its forehead; a deep periwinkle blue penguin with a white face and tangerine beak. Row 2 these same 4 animals REACTING in the exact same order. Row 3 from left to right: a golden yellow lion with a scalloped amber mane; a snow white lamb with fluffy scalloped wool and little beige ears; a lavender koala with fluffy big round ears and a large oval nose; a cocoa brown bear with tan muzzle. Row 4 these same 4 animals REACTING in the same order.

### 레서판다부터 물범까지 6종

2026년 12월 24일부터 레서판다(14번)는 게임판과 순위에서 별도 그림을 사용한다. 기존 그림의 양옆 흰 줄과 갈색 볼 무늬를 빼고 코랄색 얼굴과 크림색 눈썹, 입가를 남겼다. 다른 캐릭터의 위치는 그대로 유지한다.

Use case: stylized-concept. Asset type: transparent PNG sprite sheet of adorable animal HEADS for the same Korean matching puzzle game as the references. Reference 1 is the style of ordinary animal heads, 2 shows their reactions when matched. Match those existing materials, silhouette, scale, expression, soft squishy 3D velvety mochi toy modeling, simple bold colors, soft front lighting, huge glossy warm brown eyes, bright smiles, round pink cheeks. Faces front on only. Use the NEW layout. FOUR ROWS down equally spaced. Each head CENTERED in an equally sized square grid cell, occupying 78% of the square. Large completely transparent clear gaps surround every head on all sides. Every head separate, whole, no overlap, no outlines, no ground shadow, no frames, no tile backgrounds, no text, no numbering, no body, no neck, no extra objects. No clipping. Exactly the same animals in row two as row one, and row four as row three, but reacting JOYFULLY opening mouth and changing eyes to squeezed chevron eyes, winking or starry eyes, with same head shape, colors and features for each pair. Rows 1 and 3 have both shiny eyes OPEN, regular happy faces. PORTRAIT 3:4. THREE COLUMNS across by FOUR ROWS down. Exactly 12 heads. Row 1 left to right: a coral red red-panda with white markings and round ears; an apple-green baby dinosaur with small yellow head spikes; a bright sky blue round whale with little side fins and tiny spout. Row 2 these same 3 animals REACTING in the exact same order. Row 3 from left to right: a sunny yellow giraffe with two short brown knobs and tan spots; a warm caramel floppy-eared puppy with a cream muzzle and floppy dark ears; a fluffy white arctic seal with small black nose and little whiskers. Row 4 these same 3 animals REACTING in the same order.
