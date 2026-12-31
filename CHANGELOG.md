# Changelog

One heading per game version, newest first. Parallel branches that bumped to the same version are merged under one heading, with a subsection per change. Workspace-only bumps (assets, sim, Studio) sit under the game version they were integrated and released with. Release records and narrative history are in the wiki: [Operations/Releases](https://wiki.orchard.dastari.net/Operations/Releases) and [History/Releases](https://wiki.orchard.dastari.net/History/Releases).

## Unreleased

New entries go into a file of their own in [`changes/`](changes/README.md), not here.

## Root 0.117.0 / Game 0.89.0 / Studio 0.43.0 — Developer Mode in glass and bronze

- Developer Mode and Cellar Studio have a new look: one dark glass with bronze edges on every page. In the game all nine tools are always in sight.
- Talks are written straight into the letter that players read. Talks, people, items, names and rules stand on a calm dark ground instead of the map.
- Find or do anything (Ctrl K) opens in Developer Mode too, large pictures are sharp, and a message you have read does not come back.

## Root 0.116.4 / Game 0.88.3 / Studio 0.42.2 — Sharp windows in Developer Mode

- Developer Mode in the game: windows, fields, tick boxes and buttons are drawn from the same sharp pictures as the rest of the game.
- The hint on coming back rested says what it counts: "50% more experience for the next 400 points".

## Root 0.116.3 / Game 0.88.2 / Studio 0.42.1 — A faster Developer Mode

- Developer Mode and Cellar Studio: the editor draws only when something changes, so typing, scrolling, switching pages, moving and zooming the map are much faster. While nobody touches the map, water and flames on it stand still.

## Root 0.116.2 / Game 0.88.1 — A pointer for Developer Mode

- Developer Mode: the mouse pointer shows again, and the game no longer draws the world under the editor.
- The music player moves to Soundplan 0.21.0. Every piece sounds as before.

## Root 0.116.1 / World 0.63.1 — Less work for the world

- The world looks up the farms once for all wild plants of a moment, not once for every plant. Herbs, berries and mushrooms grow in the same places as before.

## Root 0.116.0 / Game 0.88.0 / World 0.63.0 / Sim 0.66.0 / Engine 0.57.0 / Assets 0.55.0 / UI 0.80.0 / Studio 0.42.0 — Food for newcomers, small bars above heads and one Country House

### Something to eat

- A new character starts with three apples and a loaf of bread.
- Brown mushrooms and wild berries grow around the first camp. Pick them and eat them raw; they come back after a while.
- Every mushroom you see on the main island and in Willowharbour can be picked, and it grows back after an hour. Brown ones are food. Red, purple and blue ones are for the alchemy bench and turn your stomach when eaten raw.
- Food lies on some tables. Step up, press E, and eat it there or take it along; it is back the next day. The long table of the Farmers' Union is laid for whoever is hungry, one piece a day for everybody.
- The food at the inn belongs to somebody. If you are seen taking it, you pay a little and give back what it was worth. If nobody sees you, nothing happens.
- You can cook in the hall of the Farmers' Union, at the hearth of the inn at Willowharbour and in Bob's kitchen. Marlow's fire burns all day.
- The first time you get hungry, the game tells you where the nearest fire is. Marlow has a small job for somebody who is hungry, right where you arrive.

### Bars, names and marks

- Tiny health bars replace the names above heads. Foes always carry one, villagers and animals only while they are hurt.
- Other players carry a bar for Health and a thinner one for Mana, while either is not full and when you point at or select them.
- Point at somebody, or select them, to read their name. It is written in smaller letters.
- A gold star marks an elite, and a skull marks a foe far above your own level.
- N changes between bars, bars with names, and nothing. The same choice is in the settings under Gameplay.
- In a talk, every answer that leads to a quest has the yellow mark, before the words and as small as they are.
- Foes who wonder what they heard have a thought bubble over their heads. It looked like the mark of a finished quest.
- The brackets around a chosen person fit the person, from the hair to the shoes. (BUG-291)
- Messages such as "Insufficient vigour" stand at the right edge now, above your purse. The middle of the screen only shows what a key does here.
- You can move the chat down to the bottom edge of the screen, and its newest line always stands at the bottom of its box.
- Moving goods between a bag and a window no longer says so over the window. Only a refusal does.
- The key of a lantern is named for a moment when you take it in hand, not for as long as you carry it. (BUG-289)
- Shift and the mouse wheel go through the item bar.
- Whoever is knocked out sees it: the screen goes dark and says so, before they come round a little way off. (BUG-292)

### Shops, repairs and work

- Furniture you sell to a shop now stands on its shelf, and anybody can buy it there. The list says how many are left. Furniture plans can no longer be sold by mistake for nothing.
- A repair costs what is worn away. An anvil now asks for the share of the original materials that is worn off, rounded up for each material, and no money. The anvil shows the list before you pay. Named weapons that nobody can make count as five pieces of their own material.
- You can add wine yeast to your own batch in the shared cask in Marlow's tent. Nobody can touch another person's batch there.

### Places and people

- The Country House is one house now: walk through open doorways from room to room. Rooms you have not been in stay dark until you step inside.
- The fifteen first villagers have things of their own to say, ten each, and nobody repeats themselves when you step away and come back. (BUG-286)
- Marlow and the other people of the first quests stay at their place in the middle of the day while somebody new has not met them yet.
- A camp or a farm deed can be placed from eight tiles away. (BUG-287)
- The Camp Pack finds a place far more easily. Small bushes, rocks and scattered mushrooms may stand on its empty tiles, trees may stand behind the tent, and a crown may lean over the camp.
- The older farms on the island no longer block the way. (BUG-293)
- The landing town in the north is called Ersvik. The jetty near home keeps its name, North Quay. The crossing is still closed.
- The tent, the logs and the bed rolls of the title screen lie on the ground of the clearing now.
- Whoever forks hay keeps the fork low and in both hands. (BUG-301)

### Fights

- A bow drawn with too little Vigour looses a weaker shot. Before, the shot was refused, the bow stayed drawn and Vigour did not come back. (BUG-294)
- Blows reach animals, foes and people who stand right at a bank, a wall or an edge. The same holds for blows against you, and for dodging there. (BUG-295)
- Animals caught in the walls of a house are led out again, wherever on the island they stand. (BUG-290)
- When a whole camp comes for you, one of them speaks for all. (BUG-288)

### Speed

- Walking in and near woods reuses the shade, the light and the list of visible scenery while nothing changes.
- The game downloads smaller lists of its pictures and prepares sharper pictures once for each shared sheet.
- The outfit of a person is looked up once and kept while it does not change, and so is what the game knows about each villager and animal.
- A new solo Delve draws each room as you enter it. Delves already in progress keep their layout.
- "Update ready" no longer shows on a page that already is the new version.

### Studio

- The world tables and the pack view react several times faster: references are counted once instead of for every row.
- A person can have lines of their own for passing by and still open their talk with their usual words.

## Root 0.115.2 / Game 0.87.2 / UI 0.79.2 — The mouse no longer slows the game

- Moving the mouse no longer slows the game down. Every movement made the game look through the whole map many times over, on fast computers too.
- The panel with the measurements (F3) hardly costs any frame rate itself any more.

## Root 0.115.1 / Game 0.87.1 / Engine 0.56.1 / UI 0.79.1 — A lighter interface

- The interface takes about half as long to draw, and no longer gets slower the longer you play.
- Arriving in a new place no longer stops the picture for a moment: new art goes to the graphics card a little in each frame.

## Root 0.115.0 / Game 0.87.0 / World 0.62.0 / Sim 0.65.0 / Engine 0.56.0 / Assets 0.54.0 / UI 0.79.0 / Studio 0.41.0 — Three guilds, a camp of your own, Yarrow Fold and caves under new farms

### Guilds and standing

- Garci has work for everyone at Ashguard Hall on Cinderwake. Take a white or yellow contract and check the pay on the board before you set out.
- Swear the oath to earn a bed and learn Taunt. Bring a traveller home, restock Toribio’s shelf and take the shield trial to become a Guard. The Standing page of your book shows your progress.
- The Rangers welcome visitors. Read a print in clay, take the Scout’s oath and earn your way to Tracker. Bring a traveller home, free a tangled bird or help at the bow bench. Rangers see farther in the woods and have a bunk at the lodge.
- Ask at the tower gate for a wand and a lesson. Try Firebolt in the yard, take the Wizards’ oath if you like, and work your way from Apprentice to Adept. You can still learn and cast spells on your own.
- A loose page turns up here and there. Follow its clues, mend the faded writing at a bookbinder’s press and bind your first chapter to cast Kindle from a Field Grimoire.
- Willowharbour, the castle and the Farmers’ Union remember the work you do and the trouble they see. The jobs you already did at the inn still count.
- Look for the house with a heart in your book. You can also see where you stand when you talk to someone.
- Friends get better prices and can visit some places after hours. If you wear out your welcome, lend a hand or give it time.

### A place to begin

- Select your free Camp Pack and press F in a clearing. Face your bedroll to sleep or pack up. Your things come back to you. Use the village tools while the workshops are open. A workbench, bread oven, anvil and furnace are always available outside. On open worlds, put new stations on your farm. Existing stations stay where they are.

### Recipes

- The tradespeople sell nineteen recipe books. You can also learn patterns by helping villagers, learning a skill or finding a drawing at a landmark, in a chest or on a fallen foe. A loose sheet in a house or shop still belongs to somebody.
- If you already worked at the anvil or the jeweller’s bench, you keep the patterns of that trade. Finished quests and skills you already know count too.

### Yarrow Fold and the village

- Six neighbours have moved into Yarrow Fold, beyond the Bell Lake ferry. Look on the work board for paid trips carrying apples and pears to Willowharbour or orchard tea back to the Fold. If you leave the job, the village porter will see it through.
- Bring fruit wine to Lucia in Willowharbour, or ask Tabitha or Letitia when they visit the inn. Taste a bottle to learn what to try next, then blend two or three young wines by hand. Leave your best bottle for Saturday’s fair and come back to see who took the ribbon.
- The ropemaker’s wheel and the galley stove no longer vanish for a while after the world starts.
- The saw yard falls quiet when its sawyer leaves. Unattended village machines stand still.
- Watchers hear the ground under your feet, including paths, rugs and bridges.
- Camp enemies go around rocks and trees to reach you. Cover stops their attacks.

### Caves, woods and rooms

- New farms have a passage at the south end of the cellar. Bring a lamp to explore the cave, wade through shallow streams and mine the walls to make more room. Existing cellars keep their shape and light.
- Your cellar and its cave load together when you go downstairs or return to the game underground.
- Some woods are not as closed as they look.
- On your first visit, a dark room opens gradually. Each character remembers the rooms they have seen.
- Your character remembers the doors they find along a wall.
- In the tower workroom, look closely at the carving on the bookshelf. There is a note inside for the morning watch.

### Hiding and hearing

- Enemies in camps remember where they last saw you. Get behind a tree or rock and slip away while they look. Your footsteps now tell you how far their sound carries. Away from town, mind the warnings at private doors.
- Your smoked glass now shows how far a step carries on the ground you hear, from rugs to raised bridges. It also picks up the rustle when you slip into a bush. A warning in one home no longer counts against you in another.
- When you pick a lock, the world supplies the light band for each turn. The timing, sounds and wear on your picks stay the same.

### The Delve and the sea

- New Delve runs draw each room as the party enters it. Charts still guide the first floor, and journeys already under way keep their layouts.
- Ships can launch from a crowded jetty when there is room on the water beside it. At a quay, E boards your own ship when it lies nearer than the ferry.
- The first roads, orchards and two piers of a landing town are laid out on Steinseng. The crossing is still closed.

### Look and speed

- Walking along a cliff is smoother. Only the shadows and light that change need drawing again, and the sun’s shadows move more gently.
- Walking under thick trees reuses the last two forest pictures as one fades into the next.
- Animated scenery takes less time to put in the right order for light and shadows.
- Lamps take less time to light a busy street when something far away moves.
- A missing fine detail on the ground can no longer interrupt the whole picture.
- Warm Breeze and Fair Wind now show their spell pictures above your portrait.
- The river meets the rocks at the top of a waterfall.
- Trees at the edge of a forest overlap along their leaves.

### Developer Mode and updates

- Developer Mode tells you when a live change can no longer be undone.
- In Developer Mode, you can take back a published map or a change to shared content and then do it again. If somebody published in between, the editor stops and keeps your draft. The Land brush lets you choose which parts of a landscape change together. Switch between the ground and an upper deck to work on one floor at a time.
- “Load it” now loads a new version within a few seconds, and “Later” means later: the game no longer reloads by itself afterwards.

## Root 0.114.0 / Game 0.86.0 / World 0.61.0 / Sim 0.64.0 / Engine 0.55.0 / Assets 0.53.0 / UI 0.78.0 / Studio 0.40.0 — Alchemy, found recipes, keys and picks, and a town that hears

### Alchemy

- Build an Alchemy Bench at a workbench or borrow the herbalist’s bench. Grind, heat and distil your ingredients, then leave the jars to settle while you’re away. Two people can share a bench and keep their own batches.
- Try a pair of ingredients or learn a mixture from a leaflet. Once you make a clean batch, choose “As last time” to repeat it. Four lots of Dregs make Compost.
- Brew potions for health, mana and vigour, or make a draught to help with heat or cold. Clear Spirit makes a draught last longer.
- Open the notebook at an Alchemy Bench to taste ingredients, read a Herbal or take a vial apart. It remembers your discoveries and the pairs that left only Dregs.
- Wine Yeast helps a bottle mature a quarter sooner. Plant Feed tends a three-by-three bed, and Animal Tonic gives one extra item at each of the next three gatherings.
- Coat a blade or make darts from flasks. An Antidote helps you or a friend and keeps poison away for ten seconds.

### Found recipes

- Look for drawings in wild chests, at sea and among the spoils from a camp. Read a drawing to learn the recipe, give it away or sell it. The workbench shows where to look.
- Making something by hand gives you a chance to learn a similar recipe. Your first piece gives you the best chance.
- When nothing you know matches the goods on your workbench, press Try it. A successful try gives you the piece and its recipe. Otherwise you keep your goods.

### Keys, picks, darts and sleepers

- Find keys in wild chests. Keep up to 24 on a Key Ring and open a chest straight from the ring. Picked-up keys slip onto it by themselves.
- The smith sells The Locksmith's Handbook. A Thief's Roll holds picks and tension irons. Try a Fork Pick for a steadier hand, a Lock Rake for speed or a Whisper Pick for quiet. Oil keeps a lock quiet for a quarter of an hour.
- Learn the blowpipe from the Trapper. Stand still to aim, then watch the dart fly. Plain darts hurt, poison lasts four seconds and sleep darts put unsuspecting robbers and wreckers to sleep for a minute.
- Creep up behind someone with a cosh or a sleeping cloth. Drag a sleeper out of sight before a friend wakes them.
- Press twice to strike a guard. Another guard can spot the sleeper from two tiles away even in the dark and ring the town bell. The same guard cannot be put to sleep again for half an hour.
- Take a pry bar to an old chest in the wild. Each pull takes two seconds and costs 15 Vigour. You can open an iron lock with your starting Strength. Brass takes 13 and steel takes 16.
- Two old chests now stand closer to camp. A hammer can give you away there. Look for the drag marks in the ash.
- Pebbles sound different on stone, boards and grass. Listen for muffled footsteps, splitting wood and the strain of the bar.

### What others hear and see

- You can hear nearby players walk, ride and fight. Walk low to soften your steps. Smoked Glass shows how well you are hidden and how far the sound carries.
- Enemies and shy animals hear fights, spells, doors, ropes and work at a lock, an anvil or a saw. Walls and rain muffle the sound.
- Hold a pebble and press F or click to throw it. The dots show where it will land. A watcher may go to look, but the same trick wears thin.
- Beside an old chest in the wild, press F with a great hammer for each blow. You need Strength 12 for iron, 15 for brass and 18 for steel. Each blow costs Vigour and can bring company.
- Willowharbour hears you now. A loud noise, such as a shout or a hook thrown at a wall, makes heads turn, and one of the guards comes to have a look round. By night a guard in the street turns for a door as well.
- Whoever sleeps close by wakes from a loud noise, sits up for a while and lies down again. Children sleep on.
- A noise is never a crime. What counts is what they see when they look.
- A pebble works in town too. The guard who hears it goes and looks. The second one at the same place only turns heads, and after the third they look to where it came from.
- Some doors have a thread in the frame. Go low, stand still beside the door for a moment and you find it. Then step over it low. Whoever walks through it calls a guard, who comes and has a look.
- You can throw a pebble in the smithy and other public rooms. On a farm, the throw appears only when you have permission.

### Caught and settled

- The guards of Willowharbour keep a list of what somebody saw you do. Each deed has a fixed price, in money or in minutes, and when a guard holds you the whole list is settled at once. What nobody saw is not on it.
- What you took goes back. If you have sold it, its worth is due in money. Whoever has too little pays what they have and sits for the rest, never longer than ten minutes.
- If you say nothing to a guard, you sit. "Give it back" is no answer of its own any more, and no price depends on your purse.
- The first time you would not leave a private place, a guard only shows you the door.
- A guard takes the short way through the streets. They look around an empty shop for twenty seconds, stop chasing after a minute out of sight and spend at most three minutes looking for you.
- The guard speaks to you like the other townspeople. Ask to see the watch book for the full list and its prices. The time to answer keeps running while you read.
- Pay and stay where you are, or sit behind the bars of the watch room. The clock keeps going while you are away.
- You can try the brass lock with a pick. Get out early and the old list comes back. Anyone who sees you go adds another entry.
- Talk to the Night Buyer and choose whether to sell something or pay to keep it. Prices appear in the shop window.

### The village

- Villagers can stop for a chat at a stall during a break or meet at the Willow Lantern after work, then walk home to bed.
- After supper, the inn household shares fish that nobody has bought: the last one or two portions if none sold since the previous closing, a whole batch after a full day. The kitchen can then order more fish.
- In winter, one helping of hay now lasts an animal the whole day, even on longer days. Villagers who urgently need food or water can have a plain meal or drink when neither they nor a neighbour can pay.

### Light and music

- At night, you can just make out the paving in the shadows between the market lamps.
- The nylon guitar on the title screen, the long camp theme and the cavern guardian fight now play in short recorded phrases. If they cannot load, the original recordings take over.

### Fair rolls, and faster

- The world now rolls for damage, finds and fishing. Your odds stay the same.
- In the Delve, the world rolls for enemies when each wave begins and for boons when they are offered. The rooms and prices stay the same.
- The browser can check map pieces in the background, leaving more time to draw the island as you arrive.

## Root 0.113.0 / Game 0.85.0 / World 0.60.0 / Sim 0.63.0 / Engine 0.54.0 / Assets 0.52.0 / UI 0.77.0 / Studio 0.39.0 — A castle, private places, rain and a new hotbar

### A castle over Willowharbour

- **A castle stands on the north coast of Willowharbour**, with a great court, a training ground, a garden, a gatehouse and a wall over the sea. The road goes up to its gate on a ramp, so horses and carts come in.
- One can walk through all its rooms: the court hall and the rooms behind it, the left wing, the gatehouse, two bedrooms of the right wing, and up the stairs to the upper floor, the guest rooms and the beds of the Ashguard. Lanterns burn at its doors by night.
- **One walks on its walls:** up a stair beside the gate, over the gate while carts pass below, and along the wall over the sea. The battlements are too deep for a climbing rope, but for one stretch beside the gate where ivy grows.
- What says that it stands in front on its row is now always drawn in front: gate piers, slanting walls, people on a bench.
- The shadows of a crowded place at a low sun no longer run out of room: a level drawn earlier gives way and is prepared again when it is needed.
- The walks on the walls, the upper floors, the treasury, the bedrooms and the rooms of the guards are private: a line shows it before one steps in, and guards mind. The court hall and the rooms around it are open from 7 to 21.
- Two chests of the wild stood where the castle is now. One is in the wood west of the town, the other on the shore below the castle.
- By day the moon no longer costs anything: its shadows, which nobody can see beside the light of the sky, are not made. In a wide view over the castle that is up to a third less memory for shadows.
- **The two guards of Willowharbour also walk the walls of the castle**, each at the end of their round: the Night Guard over the gate, the Lantern Guard over the gate and along the sea. Between two rounds there are minutes in which nobody is up there.
- A guard on a wall who is called leaves it at once by the nearest stair. A guard's round may lead over a deck and may pass the same place twice.
- **The guards of the town carry a burning lantern from dusk until dawn**, in the streets and on the walls: the lantern players can carry, with its light and its shadows. Whoever hides beside a guard stands in that light. By day it is out.
- **The guards also go through the castle.** Each time round one of them visits either the court hall with the rooms behind it and upstairs, or the right wing, the gatehouse and the rooms of the Ashguard. So every private room there has somebody who comes past, and long minutes in which nobody does. Never both of them are inside at once: the second leaves the visit out and goes on through the town.
- A guard finds the way through a house with several doors and floors. Whoever is led out of an upper floor comes out before the front door.
- When every guard on duty is far away, the one who is off duty is woken and comes instead. From the far end of the castle nobody would have reached the smithy in time.
- Residents who rest in a castle hall take a place on its side benches and council chairs. Nobody sits down on the throne or on the high chair beside it.

### Private places

- Some places are private now, some always and some at certain hours: the shops and workshops of Willowharbour after closing, their store rooms and bedrooms, the rooms of the inn, and the watch room. So are the rooms of the families in the bakery, the schoolhouse, Reedbank Cottage, the Fisherman's Hut, the house on the square, the house by the river and the rope walk; their shops, schoolroom and living rooms are open by day. No door is locked by it. You can always go in, and you always get out.
- You are told before you step in. A closed house has a board with a palm on its door, and the prompt says "Closed, opens at 7". A dashed line with the same palm shows where a private part begins, round every corner of it.
- A bridge or a walk above the ground may be private while everybody may pass below it, and the other way round. Whoever is below is never blamed for what is above, and the line is there before the stairs lead up to it.
- While you are somewhere you should not be, a small sign at the top of the screen says so, and whether anybody has seen you. If nobody has, nothing happens.
- Whoever sees you asks you to leave, and gives you time to go, twice. Only then they call a guard.
- If you are inside a shop when it closes, you are told and get a minute to go. The same goes for coming back into the game inside.
- New players, and everybody a quest sends there, are welcome at any hour.
- Whoever has baked ten loaves of bread is welcome in the bakehouse by day, and may use the great oven there.
- A yellow dashed line with a palm shows where a private place begins. Each player sees their own lines: whoever is allowed in sees none.
- While you are inside a private place, the name under the round map says "Private" as well.
- Nobody does anything as long as nobody sees you.
- At night the yards of the smith and the furnisher, the orchard of Applewood Cottage and the garden of Foxglove Cottage are closed, from 21 to 7. The way to the door of both shops stays free, so you can always go there and knock. The last homes of Willowharbour are closed at night too, and their bedrooms are private all day.
- When somebody in Willowharbour calls the guard because of a theft, the watch now rings the town bell. It does not ring for somebody who only stands where they should not.

### The village

- The town bell of Willowharbour can now call the town: eight strokes to and fro, heard in every street and house, and the bell swings with them.
- The bell on the green of Willowharbour rings now. At seven, at noon, at six and at nine in the evening, each in its own way, and the whole town hears it, also inside the houses. You can see it swing, unless you have asked for less motion. The stroke at every full hour is gone.
- Whoever is new in Willowharbour first hears of things to do in the town itself. Six people whose errands lead back over the water ask only after you have done one thing in the town, or have been in the world for two hours. What you have already taken on stays with you.
- The dare "Count to Ten" is for those who have done three other dares.
- Something can always be bought in Willowharbour, also at night. The inn never closes: ring the bell on the counter and the innkeeper comes. The inn also sells hot food and tea now.
- The general store stays open until one in the night.
- At every other shop you can knock at the closed door. The keeper gets up, lets you in and serves you for about ten minutes, for a quarter more than by day. The bakery, the smithy, the carpenter, the furnisher and the Archive all answer.
- A closed door now says how long it takes until it opens, for example "Closed, opens at 7, in about 8 minutes".
- A shopkeeper who sleeps no longer sells anything from their bed. If one has nodded off while the shop is open, call them from the counter.
- The windows of the inn stay lit all night, and those of the general store until one.
- The water wheel of the sawmill in Willowharbour hangs in the river now. Before, its paddles turned over grass.
- Somebody works at that saw now: Bernhardt, the father of Ada from the furniture shop, cuts her boards there from nine in the morning until five in the afternoon. While Bernhardt saws, the shaft and the blade turn. During a meal, a talk or the night they stand still. The wheel turns with the river, day and night.
- One more small house in Willowharbour, where the quay ends and the beach begins: the Tide House, with an old boat for a roof, a slate of the tides beside the door and the last lamp of the village to go out. Everybody may bake at its galley stove. Somebody sleeps there by day, in a dinghy.
- Ada sells a new book of plans, The Tide House, with nine pieces: the galley stove, the dinghy bed, a goose from the bow of a ship, a wall of mugs and more.
- Boats pass below the bridge to the field of Willowharbour as well, so that the whole river of the village is open to them. The freight cart drives over it as before: it waits for people on the bridge, and not for a boat below it.
- The Pocket Compass waits for the hour. A place where something only happens in the evening gets its mark in the evening.
- The Pocket Compass knows where the children of Willowharbour play, and no longer points at their front door while they are outside.
- Speech bubbles are tidy again: the lower edge runs straight into the tail, the box fits the words, and the lines are even and no longer touch. A call from beyond the edge of the screen has its light from above like all the others.

### Rain, light and bridges

- Rain can be seen now: light, steady or a downpour, with bright drops, splashes on the ground, on bridges and on roofs, and rings on water.
- The ground gets wet when it rains. Paths grow darker and shine at their edges, a few puddles fill, and everything dries again a few hours after the rain.
- Roofs, bridges and jetties are darker while they are wet.
- Clouds throw large, soft shadows that wander slowly over the land.
- With the light set to Basic the ground stays dry, for computers that need it.
- At night a stall, a well or a wall amid lamplight is no longer pitch black because its foot stands in its own shadow. It takes some of the light around it, and light now runs softly along hedges and walls. The night itself is as dark as before.
- On crowded places such as the village square, the light with shadows no longer switches itself off for good. Should it ever have to give up, it comes back by itself after a few seconds.
- A stair up a hill is lit by the lamps at its foot, not only by those above it.
- A narrow bridge or a wall walk without a railing can be stepped onto and off at its ends along the open side too (BUG-258).
- A deck can have a stair of its own: it rises one step on each tile, people go up it at the pace of every other stair, and one enters it only at its head or its foot. No bridge of today changes.
- `scripts/deck-walks.ts` goes over every end of every deck of a map, in and out, on foot, on a horse and with a cart.

### Slots, hotbar and crafting

- Slots, hotbar, the round buttons beside it, the purse and the touch controls have a new look: dark glass in a bronze rim. The key stands on a small seal above the slot, and counts are large and light with a dark edge, so they read over every item, by day and by night.
- What rests shows it in its slot: a line sinks through the glass and the seconds left stand in the middle. Spells show it, scrolls now show it too, and the short pause after a spell or a dodge shows on every spell, scroll and the weapon in your hand.
- Every state of a slot also has a sign or a shape, never a colour alone: a check for "fits", a cross for "does not fit", a lock, a drop for missing Mana, one to four studs for the quality of an item.
- In light windows empty slots have a calmer glass, so a bag is easier on the eye and what lies in it stands out.
- Your bag has a place of its own at the end of the purse.
- The workbench and crafting by hand have a new window: the list of everything you can make stands beside the bench, with a check on what you have all goods for. Search it, narrow it to one trade, or show only what you can make now.
- Pick a recipe and press Make: the goods come straight out of your backpack, your pouches and the nine places. Place still lays the pattern out, and laying things out yourself works as before.
- The anvil and the other trade benches look the same way and show your backpack beside them.
- Make one thing in a trade, and your recipe book shows its other ordinary recipes: 92 more for leather, tailoring, woodwork, smithing and jewels, clothes and boots and tools among them. Finer goods stay to be found.
- In the recipe book, the ticks beside recipes you can make are no longer cut off, and the pictures have some room between them.
- Starlit Regalia, a set of light cloth for whoever works with spells: a crowned hat, a robe with winged shoulders and two stars that float over them, gloves, trousers, slippers with small wings and a night mantle in which stars come and go. Worn together it gives mana, brings it back faster and sharpens the mind.
- Raven Vestments, a dark set of light cloth full of feathers: a hood with a beak of bone, a robe with a small lamp at the belt, gloves and boots with claws, and a cape of feathers that lift in the wind. It helps against poison and gives mana.
- Both sets are sewn at a workbench, and their cloth takes dye like all the rest.

### A longer day

- The live world goes over to a day of 200 real minutes, three hours and twenty minutes, soon after this release.
- The world can have a longer day. An owner or administrator chooses it in Developer tools, page World, beside the look: 46 to 700 real minutes, with a second press to be sure. It warns of lengths that show the same hour every evening. Date, sun and weather go on from where they are. Until somebody chooses, a day lasts 46 minutes and nothing changes.
- Crops, fruit, casks and everything that waits keep their real time. Villagers walk in real time, but eat, sleep and earn by the day.
- On a longer day the rain comes in showers: a quarter of an hour of rain, ten grey minutes, and so on. A rain day of spring and autumn has three at 200 minutes, one of summer and winter two. Each shower may be light, steady or a downpour.
- The ground is wet after two minutes and the puddles full after four, however long a day lasts. The sun dries them, so they stay wet between two showers.
- The wind turns every quarter of an hour, also on a longer day. The Weather Glass then shows the wind of now and the next two, and tomorrow's showers.
- A day of 46 minutes has the same rain and the same wind as before.
- On a longer day farm animals, hired hands and workshops keep their real time. An egg, milk and a hand on the neck come round every three quarters of an hour, as they do now; winter is the winter of the world. While a day lasts 46 minutes nothing changes.
- A farmhand costs the same for the same work. On a longer day the pay box says how long the work goes on, and holds the pay of three such days.
- A worker in a workshop does several rounds of work and pay in the shift of a longer day. The list of workers says how many at most.
- What the animals, the rack and the nest say about time is now in real time: "one egg each every three quarters of an hour".
- Leek, cabbage and garlic grow outdoors in winter too, as rye does. All else waits for spring or stands under glass.
- On a longer day a meal at the inn sees a boat every quarter of an hour, and its guests ask players for fish: 30 bronze each time. The fish of the village are not touched. A meal of today's length is too short for it.
- A quest that waits for the evening says how long that still is: "after nine in the evening (in about 40 minutes)".
- Harvest Moon shines once a night on a longer day, and once a season while a day lasts 46 minutes.
- Bread day in Willowharbour is every fifth day, not every seventh.
- The children tell of a dare from eight in the morning until eight in the evening. Before three in the afternoon they are at home, so one asks there; on bread day they are outside from eight. They play in the shop, the forge or the kitchen, so nobody has to walk into a bedroom to ask.
- Bed Straw, made from two hay and a fibre, covers a bed. Jane's gardening book teaches it, also to whoever has read it already. In winter the crop under it goes on at half speed. It lies until you harvest. Under glass, in a cellar and for leek, cabbage, garlic and rye it is not needed, and the game says so.
- A crop that sleeps through the winter says so when you point at it.
- Developer tools, page World: "How long is a day" shows on your own screen how a day of 46, 200, 450 or any other number of minutes looks. Sun, moon, shadows, lamps and lit windows follow it. It is only a look: the world, its shops and crops and everybody else keep their time, and one press or a reload ends it.
- The rules of a thing in the world, such as a gate that shuts at night, and the street lamps after a new map now go by the running clock. Before, they kept the hour at which somebody last turned it (BUG-259).

### Faster and lighter

- The way from the camp into the world is shorter on a first visit and after an update: the game fetches its last large file while you choose a character.
- The first visit to a land loads much less: a square of the map asks only for the families of pictures that stand on it, not for every newer picture of the game.
- Pictures of castle, garden and other walls are loaded only near the places where such a wall stands, not in every part of the map, the open sea included.
- The sea, the rivers and the ground of your farm are painted in less time too.
- The rock walls of your farm are painted in less time after you dig, build or arrive.
- Rain costs less: the wet and the ground below it are now one picture, and by the sea they are no longer made anew with every wave.
- When a list of the art does not arrive on a bad line, the game asks for it again by itself. Before, everything on that list could stay away until you loaded the page anew.

### For whoever builds the world

- Developer Mode: a new tool, "Private", on the map (under Regions) and in Rooms. Paint a yard, a deck, a whole room or a part of one, or take the shape of a region that is there, and say in one panel who may come in and when, who may never, whose place it is, what its people do and where one ends up.
- In a whole house with a door one can choose that its people know of somebody without seeing them. It is off by itself.
- "See it as" shows the yellow or red line as a stranger, a guest, a new player or somebody on the list sees it at any hour, and "Can you get out?" finds spots nobody could leave. The painted tiles and the rule go live together, and one press takes back both.
- The world can clear away old ground of a land that has been published anew. It first says what would go, keeps the ground that is shown and the one that the way back needs, and never touches the island.

## Root 0.112.0 / Game 0.84.0 / World 0.59.0 / Sim 0.62.0 / Engine 0.53.0 / Assets 0.51.0 / UI 0.76.0 / Studio 0.38.0 — Every weapon its own way, a deeper Delve, and children in the village

### How you walk

- Everybody gets about a little more slowly, so that the islands are larger to live in: walking and running by an eighth, horses by 15 %, sailing ships by a quarter. Rowing boats keep their new pace. Running costs less Vigour a second, so the same way costs the same.
- Carts behind a horse or pulled by hand, and every kind of ship with its parts, keep their ratio. The Sea Serpent warns for longer.
- Enemies, their warnings, animals that follow you and townspeople keep step with the new pace: a fight is as hard as before.
- Speed can be learnt: Hunter's Stride (walk and run faster) and Soft Step (walk low faster) in the Combat tree, Horsemanship (faster horses) in the Journeyman tree. Learnt to the end, a walk and a horse are as quick as they were for everybody before.
- Skills, food, drink and gear together make nobody more than 30 % faster.
- Whoever stands still on the low walk stays low. It used to end after two seconds.
- Whoever holds a key goes on walking when the network of the computer changes for a moment. Before, they stood still until
  the key was pressed again.

### How you fight

- **Every kind of weapon fights in its own way.** Swords, thin swords, great swords, axes, great axes, maces, great hammers, spears, halberds, daggers, pairs of daggers, fighting staves and whips each have their own wind-up, blow, reach and speed. You see the blow coming, and the trail in the air is exactly as long as the blow reaches.
- **More than one blow.** Press F again right away for a second blow from the other side. Hold F until the weapon glints and let go for a heavy blow that hits hard, pushes and makes most enemies reel.
- **An art for each kind.** Learn Weapon Arts in the Combat tree, then press Y: turn a blow aside with a sword, leap with a great axe, hook with an axe, daze with a mace, thrust through several enemies with a spear, pull with a whip, and more. Press Y while you draw a bow for three arrows at once, a shot through, or a heavy bolt. With a shield, F while blocking pushes enemies back.
- **Hits can be felt.** Whoever is hit shakes and is pushed, sparks fly, and your own arm stops for a blink.
- The warning on the ground now ends where the blow ends: behind a rock or a big stone the ground stays free, so you see where you are safe.
- A weapon that is struck with both hands leaves no arm for a shield: it hangs on your back until you change weapons.
- **Bows, crossbows and slings** draw at their own speed and shoot as far as they should. Short bows are quick, long bows carry farthest.
- **70 new weapons and shields** from the first island up to level 58: great swords, mauls, staves, whips, throwing knives, bucklers and tall shields. Most are made from blades, shafts, handles and grips by smiths, woodworkers and leatherworkers. For the far north there are four sets: storm glass, cinder, scale and moon silver. Legendary ones can lie at the entrance when you win a Delve.
- Legendary weapons and those of the four sets leave a trail in their own colour.
- The card of a weapon tells you its kind, reach, speed and art.
- Five new staves and wands from level 26 to 50: ember wand, brazier staff, moon wand, storm staff and star staff. Each shows a sign of its own at its tip while you gather a spell.
- Orbs: carry one in your other hand beside a wand. There are four, from the glass orb at level 8 to the moon orb at level 42. All of it is made at the workbench.
- On a phone, hold F for the heavy blow, hold F and tap R for the art, and tap F while you draw a bow for its special shot.
- A rare catch can bring up **scales** with the fish, and **spider silk** hangs behind some large rocks.

### The Delve

- The Delve is a new place on every visit: eight grounds (cavern, caldera, crypt, root hollow, ice cave, flooded ruin, glowcap hollow, stepped tomb), each with its own rock, floor, water, light and small life, and great things in the middle of its rooms: crystals taller than you, a smoking vent, a frozen fall, a fountain with a stone face, a mushroom as large as a house, a disc of gold over running sand. Their walls wear what grows or hangs there.
- Rooms have a purpose now. Fight, cross a passage of floor spikes, darts and falling stone, solve a riddle with levers, weights, mirrors or water, dig a vein, rest by a spring, open a chest that somebody guards, or pay to get into a locked vault.
- Every guardian fights in its own way: falling rock and headlong charges, rains of embers, roots that hold your feet, breath of frost and shards, an undertow, rains of spores, sand that gives way and pulls you in. The ground shows each blow before it lands. At half its Health it rises and learns something new. Elites and the keepers of hoards have a trick of their own.
- A guardian's hall fights beside it. When it gets up, a seal in the floor begins to glow, and stone teeth, thorn roots, ice, spores, water, fire or small obelisks break out in a pattern you can read. It sleeps again when the guardian lies still.
- A guardian falls and gets up again, twice, and each time one more seal in the floor wakes. The creatures below stand more than one blow now.
- At every stair you choose: go home with what you found, or go on. What you had when you passed a guardian is safe. If you fall, you lose only what you picked up after that.
- Up to five friends go down together. If one falls, leaves or loses the connection, the others go on.
- The way down goes on below the third guardian, to the twenty-fourth room. The deepest vaults hold relics.
- New finds: rime crystal, root amber, lantern spore, desert glass and river pearl. Jewellers make a Rime Lamp, an Amber Lamp, a Spore Lamp, a Dune Lamp and the Pearl String from them. Charts lead the next run to the ground you want.
- Deep in the Delve, each kind of ground now and then gives a piece of the clothes made for it.
- You can hear the Delve: spikes that break out nearby, stones that fall, a gate that opens, and the seal when the guardian gets up.
- The hall above has become a camp of delvers: a great shaft with a winch in the middle, a board that shows the grounds, ropes and lamps to look at, and a fire to meet at before you go down.

### Willowharbour lives

- **Ten children live in Willowharbour.** From three in the afternoon until eight in the evening they are outside: on the quay with the gulls, on a post beside the boats, at the well, under the big trees, in the orchard. They run, sit, talk and hop about, and each of them has a face, clothes and words of their own.
- At eight they run home, each to their own house and their own bed. Look for them after dark, and you find them asleep.
- Nothing ever happens to a child. Nobody can hurt one or take anything from one, and no enemy ever sees one.
- You can talk to the children of Willowharbour. Whoever talks to a child has their time, and nobody can wake one who is
  asleep.
- Between three and eight in the afternoon some of them have a dare for you. A dare takes a few minutes and needs no
  strength and no coins. If it goes wrong you simply try again. Whoever does it gets a button.
- Willowharbour has a bakery. The family bakes from early morning, sells bread over the counter, and lets everybody use the great oven behind it. Bread is new: one dough and a piece of wood make two loaves, in any bread oven.
- A schoolhouse with a bell on the roof stands in the grove north of the inn. Go in, look at the slate wall, the painted map and the cabinet of finds, and ring the bell.
- Two families have moved into the cottages by the river. Reedbank Cottage has a gardener who joins fruit trees, a workroom with a coat on its stand and a pair of scales, and a kite in the boys' room. The Fisherman's Hut has a net to mend, three berths side by side, and a board that says who is out and who is in.
- Three more houses. Lucia Roulier, of the council, lives on the square: a long table for eight, the whole town carved
  from firewood, and a book that says what the town pays for. Tabitha Koens, the midwife, lives below a great reed roof in
  the wood by the river, with a stork on the chimney and a round room for tea.
- The rope walk stands on the way to the mill. Letitia Cassel lets everybody use her wheel: eleven strings become four
  ropes there in one go, where a workbench needs twelve.
- Everybody in the village has a bed now: double beds at the smithy, the store and the farm, low beds and small beds where children sleep, and a bed of hay in the barn.
- Ada sells seven new books of plans: the things of the bakery, the things of the school, family beds with a bed for two among them, the cottages by the river, a house on the square, a house by the river, and a rope walk.
- Select somebody in town and the frame tells you their full name: Nell Swigg, Mara Versluijs, Fin Profett. Above their heads everybody keeps the name people call them.
- The people you meet in your first hours stay at their places until one in the night while somebody new has not met them yet.
- Somebody who asks for a quiet moment no longer welcomes you in the same breath.
- Whoever closed the game in the middle of a talk left that person standing there for good: no work, no way home, no sleep. Now they go back to their day about half a minute later.
- Whoever is asleep no longer has a quest sign over their head. It is back when they get up.

### What belongs to somebody

- Some things in the shops and the inn of Willowharbour now belong to somebody. Walk low beside a silver goblet or a clock and you can look at it, and then take it. It always takes two presses, and it is only offered while you walk low.
- What you take goes under your coat, not into your bag. Whoever sees you tells you to put it back the first time. The next time they call a guard.
- Two guards walk rounds through the town with lanterns. They never strike. They speak with you first: give the things back, pay, or sit in the watch room for two minutes. If you say nothing, the things go back and it costs nothing. Off duty they sleep in the watch room.
- For a while the owner asks a little more of you. It is always forgotten again.
- On the quay, from ten in the evening until five, the Night Buyer takes such things and does not ask where they are from. They pay half, and less after a lot on one day. For a price you can keep one thing a day openly. By day they are asleep in their bedroll at the end of the landing stage.
- Some cupboards, desks and chests in the shops of Willowharbour are locked: iron, brass and steel locks. With a Tension Iron and a Hook Pick you can open them while you walk low.
- Picking a lock is a small game of timing: hold, the pin climbs, let go in the light band. A slip can be heard, and the third one breaks the pick. If you would rather not play, work slowly: it takes longer and nothing slips.
- What lies inside is your own copy, once a day. Some locks have a key that hangs somewhere.
- The smith sells picks and irons, and both can be made at an anvil.
- Nothing of another player can ever be taken, and the chests and houses of players cannot be picked, by nobody and with nothing.
- Seven locked chests stand in quiet corners of the islands: an old camp, a ruin, a moor, a hill, a lagoon, under the giant trees and beside a wreck. They belong to nobody, so nobody minds who opens them, and you do not have to walk low. What is inside is honestly yours. Each chest fills again for you every day.

### Out on the islands

- Seventeen new people live and work out of doors: a ferryman, a mountain guide, a trapper, a camp smith, a pedlar with a pack horse, a herbalist, a shepherd with an old dog and others. Each has a day of their own, works with real tools, rolls out a bedroll at night, sells something and wants something. They talk about the weather and the hour, and about what you have done.
- Two bands of robbers have made camp, one at the edge of the woods and one on the coast, each with a leader and weapons of their own. They say so before they start, and they give up and run before anybody comes to harm.
- The mining camp has guards of its own: a spear, a bow and a captain.
- Camps have fires, tents and crates that belong to them.
- Robbers and other camps out of doors who have walked home after a fight can be fought again at once. They no longer stand
  there untouchable while somebody stays near, and they are all back in full Health, as before.
- New clothes and tools, from the fur collar to the wide hat.
- Bridges can be walked over and rowed under: the river goes on below them.
- Places of the land can have a second level above the ground, such as a high bridge over a road. People, animals, horses and carts go over and under the same spot, and whoever is below sees the floor above them turn see-through.
- Arrows, blows, spells, prompts and things on the ground stay on their own level, and a watcher on a bridge does not see who is right below it.
- The climbing rope also hangs from the edge of such a place, if there is ground below that one can walk on.
- The main island has its first bridge: stone, over the river east of the arrival stone. Walk, ride or drive your cart
  across it to the hill of the mage tower, a third of the way round the lake. Boats go through below.
- Rain falls again where you can see it, with drops and little splashes, by day and by night. On windy days gusts and
  leaves blow across the land, and clouds draw their shadows over fields and roofs.
- Boats pass below three bridges of Willowharbour: the brick bridge, the bridge of the cobbled road and the oak bridge to
  the greenhouse. Before, they stopped on top of the back wall. The bridges look as they did, and people, horses and carts
  go over them as before. Only the bridge to the field still stops a boat.
- The Old Drains under Willowharbour have grown into a maze that takes some ten minutes to cross: channels with bridges, a cistern, warm pipes, old stones, and more than one way in. Look for two new hatches, by the brook and behind the smithy.
- Three wheels move the water down there: one draws up a grate, two flood one way and dry out another. Nobody can be shut in, however they stand, and a wheel turns back by itself after a while.
- You see what your eyes reach from where you stand. What lies round a corner is dark until you have been there, and afterwards you remember the place but not who is in it. People come out of the dark little by little.
- Nobody has drawn a map of it. At some forks a chalk arrow points to the nearest way out, and here and there somebody has left something behind.
- Whoever stands in the old tunnel when this comes finds its two ladders as they were.

### Machines and workshops

- A boiler no longer has to stand by the river: lead a water pipe to it.
- The spinning frame turns fibre and wool into string, thread and yarn, and the power loom weaves them into cloth. The cloth has no stars: for those you still sit at the loom yourself.
- Three more machines for a shaft: the paper mill makes paper from fibre, the power lathe turns handles, poles and bowls, and the power mixer stirs dyes and tanning liquor. The millstone also grinds bark, and the power loom weaves canvas from thread.
- The belt furnace smelts what a belt brings, as fast as the furnace you feed yourself, and the drum tannery tans four hides at a time.
- The foundry pours bronze, the tunnel kiln burns three bricks or panes at a time, and the trip hammer beats bars into plates, rods, nails and chain links.
- The powered sawmill and the powered crusher can be made at the workbench. They saw planks, beams and blocks, and crush stone, crystals and gem ore. The build menu shows them to whoever has one in the bag. The mill also saws beams, when you choose them in its window.
- A loader fills the horse cart that stands before it, and a hopper with its back to the cart empties it onto the belt. Goods with stars stay on the cart.
- The menu to build a workshop has its parts under headings: machines, belts and boxes, turning power, shafts and gears, pipes and tanks. It also shows the whole price of a part. Before, it left out what did not fit.
- The sails of a windmill turn faster the harder the wind blows, a horse that is tied to a hitching rail stands there on its rope, and the fire in a working furnace or boiler shines at night.
- A machine window never cuts off the line under its picture any more, a boiler with a pipe shows its water where it belongs, and pipes are no longer counted as belts.

### Sooner in the world

- The game opens sooner: the page asks who you are while the rest of the game is still on its way, and the camp stands before you much sooner.
- The game connects to the world while its windows load, so a first visit on a slow line sees the land sooner.
- A new visit no longer downloads the game's content again when the browser already has it. When the world gets new content, your browser fetches it once, keeps only what changed, and remembers it.
- After a reload the world stands on the screen sooner: pictures that are still missing no longer wait behind the sharper copies of others, and the game no longer checks its own content again at every start.
- The world no longer stands still for a moment when somebody enters it with a new character.
- The world has less work with the people of the villages: who sleeps or stands at work is no longer read again at every beat.
- The world goes on after a step that failed, and after something new was published that nobody can get yet.

### Put right

- E at a door opens the door, also when you press it the moment you arrive and a market stall stands beside it.
- The list of quests no longer says "Done" about something you have not done yet. It could happen when a quest had two tasks one after the other.
- The offer of an errand for a higher rank in a union now says which level that rank asks for, and whether you have it.
- Letters typed into the game no longer hide every house, tree and person. The two keys for that work only while the F3
  panel is open.

### Made, but not in the world yet

- Great foes are coming: the River Giant, the Parasol Queen, the Rime Stag and more, many times as tall as you. Each has its own way to fight, changes it twice as the battle goes on, and shows on the ground where it will strike. A plate with its face and its Health stands at the top of the screen, the view leans up so that you see its head, a sword or an arrow hits it wherever it touches, and every one leaves something for a trophy in your home.
- Fifteen new beasts for the lands further north. In the low waters the Bog Crawler, the Leech Swarm and the Marsh Light that calls you to it; in the dry lands the Sand Scorpion and the Bandaged Dead; in the hot basin the Coil Snake, the Clay Blower and the Snap Plant; among the great mushrooms the Spore Folk, who mend each other, and the Puffball. In the snow the Ice Wolf, the Frost Shambler and the silent Frost Owl; in the pale wood the Shard Crawler and the Shade. Each shows what it is about to do, sleeps, and drops something a trade uses.
- Forty pieces for castles are drawn and wait in the box: pillars, tall windows, thrones and high chairs, long tables, banners with signs, desks, shelves, chests, beds, boards with arms, and the targets, jumps and beams of a training ground.

### For authors

- Developer Mode reaches nearly everything that can be changed without a release: shops, loot, enemies, animals, crops, machines, magic, rooms and names. Press on something in the land to see which pages can change it. One press publishes, one press takes it back. It opens from the menu too, also on a phone, and coming back to it takes about a second.
- Cellar Studio and Developer Mode answer faster: a change to an item, a person or a quest takes half as long to show, and taking it back or opening a page is there at once.
- A tool "Decks" in Studio and in Developer Mode paints places with a second level, and the bridge brush also lays a bridge from hill to hill.
- Each place with planned rooms has a line of sight, off, soft or full, in the room editor. Off is as before. A thing with the tag `blocks_sight` closes the view while it is shut.
- A plan of rooms can hold water, bridges and wheels, and lamps stay behind the walls where one does not look through them.
- Two more stones to build with, **fortress** (river stone, slate) and **palace** (cream stone, blue slate). Both come bare and under snow, and share one plan of sizes, so a place can be built in either. The house brush and the bridges know both, and there are two more ready houses: a watch house and a garden hall.
- Walls in three heights that join in all eight directions, whole, broken and with piers and lamps. A low wall runs into a wall, and a wall into a high one. A new kind of wall to paint: the way on top of a wall, with its parapet, a gate that it goes over, an arcade with a terrace and a long stair.
- Towers, gates, stairs, faces for terraces, ruins, things to hang on a wall, and joints to rock, water and lawn.
- A person can have a family name. A text says it with `{family:npc:…}`, and the page of names in Cellar Studio renames a whole family in one step.
- The base speeds and the limit are content rows (`balance:travel_*`), so others can be tried in a running world.
- A camp that is given more or fewer people no longer stands still for good. It begins anew with its new number as soon as nobody is near; a beaten one still waits as long as before. The people of a camp that is taken out go away.

## Root 0.111.0 / Game 0.83.0 / World 0.58.0 / Sim 0.61.0 / Engine 0.52.0 / Assets 0.50.0 / UI 0.75.0 / Studio 0.37.0 — A farm that lives, trades with a name, and letters in the box

### A new start

- Fourteen new quests about the people of the village and the farms. Anybody can take them. Most have more than one end, and some change a small thing in the world for you afterwards.
- Scenes of quests can use the recorded sounds of the game.
- A new character now begins in front of a campfire and a merchant with something to ask, not alone in the woods. Characters you already have stay where they are.
- Fin's First Catch can be finished again: the dock had been built over the teaching pool.
- Quests that wait for night or for a season now go by the clock on your screen.
- The quest list writes long goals out in full, and says with whom to speak when nothing else is left to do. The Pocket Compass points to them.
- When a tool does not reach far enough, the screen now asks you to step closer.
- While a scene plays, nothing else stands in the picture. The list of quests no longer hides behind the panel of work in Willowharbour.
- The quest list ends above your tools and can be scrolled, however many quests you follow.
- Cellar Studio knows the people a quest brings along, plays scenes when you try a quest, and can put a stage behind an answer or a scene.
- Rested: who was away learns half as much again for a while. After twelve hours away the rest is full. It never runs out by itself, and nobody learns less than before.
- The work of Willowharbour now hangs on a real notice board: jobs with their pay, supper at the inn, goods for the cart and the ferry, and what can be done at the kitchen, the ferry landing and the farm.
- Places go by their names. You open the board with the round letter button beside the others, or ask a person with work to give: "Is there work for me?"
- The round map stays free on a phone.
- The supper of the inn is told in plain words, and no dish on the menu is cut short.
- The field map lies open in a frame like every other window. The coast is inked, names and buttons use the game's own letters, and two fingers draw it nearer.
- The board at a ferry dock shows every shore with what waits there, and a button to sail.
- Expedition rewards are all in sight at once, each with its goods and its own button. You no longer page through them.
- Donating apples to Bramble's cart is an action like any other, so it works with the button of the thumb.
- On a phone, selling an apple or a pear to the merchant of Willowharbour shows its price in coins beside the button.
- On a phone, the windows for rewards and for the ferry no longer break names in two.
- A window with a single thing in a row, such as a reward with one good, has no big empty hole in it any more.
- "Donate 2 apples" shows only where Bramble can take them, not with a lamp post in between. The cart page says where to stand, and says it in plain words when Bramble is on the road.
- At the supper, a chair that nobody has taken is called free, not booked.
- Talks are easier to read: what you came back for stands first, long goals are shown whole, and a refusal is no longer hidden behind the window.

### Drawn anew

- Cows, pigs, sheep, hens and the cock are drawn anew: real coats for every breed, wool that curls, legs that walk without sliding.
- Farm animals now start when something frightens them, run away in a gallop with flapping wings or a lifted tail, lie down to rest facing any way, and show it when they are hit.
- Hens, geese, ducks and swans turn their back to you when they walk away.
- Geese, ducks, swans, frogs, mice, snails, camels, scarabs, vultures and capybaras are drawn anew as well.
- Geese swim on the water instead of standing on it, frogs hop instead of croaking along, mice and snails no longer walk backwards, a vulture flies towards you and away from you, and snails creep into their shell to sleep.
- All 25 crops are drawn anew in every age, and each grows in three shapes, so a field no longer looks like a pattern.
- The little crop signs are new too: weathered boards with the crop painted on them.
- Leaves turn over and over in the wind, and rain, its splashes, gusts and the shadows of clouds are drawn finer.
- The coop, shed, silo and both greenhouses are drawn anew, with real boards, roofs and glass.
- Beds, tables, chairs, clocks, stoves, plants and all the other old furniture are drawn anew in the same detail as the newer rooms. Everything stands exactly where you put it.
- The beehive, the wild hives, the cooking fire, the archery target and the red market stall are drawn anew. The cooking fire flickers and throws sparks.
- The workbench, chest, furnace, anvil, torch, sprinkler, fruit press and signpost are drawn anew. The lid of a chest really swings open.
- The old cottages, farmhouses, the river hut, the carpenter, the grey barn and the windmill are drawn anew. Their windows light up in the evening where they always did.
- On the land of fire the trees with leaves of flame, the basalt columns, the crystals, the ember flowers and the thorn bushes are drawn anew. Some bushes still smoulder.
- Stones and reeds in the water, the pond, the fountain on the square, the cellar ladder, the cave timber and three old floors are drawn anew.
- Horses have a mane of single locks, a shining coat with muscles under it and a round shadow, in all five colours, also under a rider and before a cart.
- The cinder ore in your bag glows in its cracks.
- Dust, sand and snow fly up behind you when you run, water splashes when you wade, and in autumn the leaves of the woods hop up behind your heels. Hooves do it too. With reduced motion the ground stays still.
- The shadows of the fish at a fishing place are drawn anew: two fish swim round each other under the surface, in the shade of the water they are in, by day and by night.
- The lamp beside the door of a large house lights the steps and the ground before the door at night, not only its own wall.

### Your farm

- Animals of your own live on your farm. Buy a lamb, a calf or a chick from Farmer Bob and bring it to a barn or a coop. It grows up in a few days.
- Shear your sheep and watch the coat grow back. Milk your cows with a bucket. Hens lay their eggs in nest boxes.
- Animals graze by day and go in at night. In winter they eat hay: make a hay rack and fill it before the snow comes.
- A hand on the neck every day makes an animal happy. A happy animal gives more, and its goods have more stars. A forgotten one gives less, but it never dies and never runs away.
- Press milk into cheese, and fry eggs into an omelette.
- Bees are quicker when flowers grow near the hive: fruit trees in spring, sunflowers and garden flowers. Many sorts are better than many of one.
- Farmhands: build a Farmhand's Hut and somebody moves in. The board beside the door sets the work: water the field, pick what is ripe, carry goods to the chest, or feed the animals and gather eggs. Put a day's wage into the pay box, and the hand works from seven to six.
- A hand needs a chest near the hut, is slower than you, and its goods have at most three stars. The finest things are still your own.
- Fruit, vegetables, dishes and wine can now have one to five stars. They come from care, never from luck: the soil and the season a plant likes, steady water, compost, picking in time, and your Farming level.
- Stars stay on the goods in the press, the cask, the mill and the kitchen. Good fruit makes better wine, and a bottle tells its year and who filled it.
- Goods with stars sell for more, dishes and wines with stars do more and last longer, and good food fills more. Selling and handing in takes the plainest first.
- Compost also feeds the fruit trees on your farm, for a whole year.
- A Grower's Notebook, made at a Workbench, tells how many stars a plant will have and what it still lacks.
- Grow your own vineyard: red, white and golden vines stand in rows on posts and wire, and change through the year from bare wood to buds, leaves, grapes and red leaves.
- Prune your vines and fruit trees while they rest. A cut vine gives a new cutting, and its grapes are better for three years.
- Grapes like a slope. On flat land they still ripen, but the very best ones grow where the ground falls away.
- Tread your grapes by foot in the new treading tub. Feet are slower than the press, but they keep the best fruit at its best.
- White and golden grapes make wines of their own.
- Four new crops from far lands: rye, which grows even in winter and loves snow; rice and cranberries, which love wet ground; and the prickly pear, which loves the dry heat. The farm shop has the seeds.
- Rye makes flour as wheat does. Rice and cranberries make Cranberry Rice at the oven: whoever eats it heals faster for an hour.
- The date palm: plant a date seed from the farm shop and it grows from a sprig to a tall palm. In summer and autumn its dates hang in golden bunches, and you pick them one by one. It loves dry, warm land.
- Dates, eggs, milk, honey and flour make a Date Cake at the oven.
- Decide who may come onto your farm: only your own people, your friends as well, or everybody. Change it at the door of your house or at a Farm Sign, a new thing to build whose picture shows what holds.
- Somebody stands before a closed farm? They can knock. If you are at home you can let them in for the day, let them in for good, or say not today. Visitors may look around; what they may touch is still up to you. Farms of today stay as open or closed as they are.

### The Farmers' Union

- The Farmers' Union takes members. Talk to Bob, or to Tavi, Nell or Mara in Willowharbour, and choose "Farmers' Union".
- Dues are paid every fourteen real days from your purse, up to six times ahead. You are reminded in time, and there is a week of grace. If you stop paying, your membership only rests: you owe nothing and keep your rank.
- Members pay ten percent less for seeds and produce at union shops, and get five to ten percent more there for crops, fruit, eggs and milk, by rank.
- Union shops sell saffron, valerian and a union sign to members. What grows from them is for everybody: Saffron Rice for your mana, Valerian Tea to rest.
- Goods sold at a union shop earn you standing. With standing and four tasks for the union you rise from Hand to Elder.
- When your dues in the Farmers' Union run out, a letter with the bill comes to your mailbox. Pay it there, or at a union shop. Leave it and you owe nothing: the bill goes away and your membership rests.
- Paid-up members of the Farmers' Union can rent a stall on the square of Willowharbour, 200 bronze for a real day, up to fourteen days ahead. A slate on the front shows which stall is free and where somebody sells.
- Lay out up to eight stacks, each at your own price. Everybody can buy, one piece or all, also while you are away. The coins go straight into your purse.
- When the rent ends nothing is lost: goods that nobody bought wait for you at every stall.
- The errands of the Union come one after the other, each with the rank before it.

### Trades and workshops

- What you make in a trade can now have up to five stars. Skill in the trade gives up to three: at 3, 6 and 10 ranks. Good materials add the rest, so fine leather makes a finer saddle. The bench shows the stars before you start.
- Shops pay the same for every star. Some village orders ask for good work with two or three stars.
- Good work keeps its stars when you put it up at home and take it down again.
- Leather is a trade of its own now. Scrape hides on a Fleshing Beam, grind bark in a Quern, stir tanning liquor in a Mixing Tub, and lay up to four hides in a Tanning Vat. The longer a hide lies, the stronger the leather.
- Work at the new benches and at the Saddler's Bench takes a moment. You see your hands move and the bench at work, and everybody near sees it too. You can stop at any time and lose nothing.
- New goods: leather strips, buckles, a Stitched Purse, a Saddle, a Fine Saddle and a Master's Saddle. The last two need skill in the trade.
- Six new Leather skills in the Journeyman tree.
- Tailoring is a trade of its own now. Spin thread on a Spinning Wheel, weave cloth on a Hand Loom, stir dyes in a Mixing Tub and sew at a Tailor's Table.
- Jewels are a trade of their own now. Shake sand in a Sieve, and cut stones and draw filigree at a Jeweller's Bench.
- New goods to sell: Pin Cushion, Cushion, Banner, Curtains, Fine Cushion, Master's Tapestry, Wire Ring, Fine Brooch and Master's Jewelled Egg. The finest need skill in the trade.
- New things to work with: linen thread, bowstring, canvas, silk cloth, quilted lining, three dyes, fine chain and the Brilliant Ruby.
- Thirteen new skills in the Journeyman tree: seven for Tailoring and six for Jewels.
- Spider silk can be found now: one large rock in five has an old web behind it.
- Woodwork has its own benches now: a Treadle Lathe, a Steam Box and a Joiner's Bench. Make handles, long shafts, bent wood, chests, barrels, a Turned Bowl, a Fine Casket and a Master's Cabinet.
- Smiths have new goods to sell: a Coat Hook, a Fine Lantern Bracket and a Master's Iron Rose.
- Fourteen new skills in the Journeyman tree: six for Woodwork and eight for Smithing. Skilled smiths need fewer blows, and their metal stays bright longer.
- New buyers in Willowharbour: Tavi, Ada, Mara, Rowan and Bram each ask for goods of the trades and pay a bonus for a full order.
- Finished goods belong in your home too. Hang the Banner, the Curtains, the Master's Tapestry, the Coat Hook and the Fine Lantern Bracket on a wall. Set out cushions, the Turned Bowl, the Jewelled Egg and the Iron Rose. The Fine Casket and the Master's Cabinet hold your things.
- A merchant's list of orders no longer goes empty after you deliver one.
- Bring grain to your workshop: the millstone turns wheat into flour, and the packing table packs flour into sacks. Planks, apples and bricks go into crates.
- New ways to turn a shaft: a windmill, a horse that walks in a circle for its feed, and a crank for your own hands. A joining gear puts several of them on one shaft.
- A gauge shows how much of the power is in use, and a clutch turns a whole part of the works off.
- The sorter sends the goods you choose straight on and all others to its sides. Tell it one kind, or a whole group such as all ore.
- Belts may cross: a belt bridge goes over another belt, a shaft or a pipe.
- The crane arm takes goods from one machine and puts them into the next.
- Water runs through pipes: pump it out of a stream, keep it in a tank and fill barrels with it. The juice press and the essence still give juice, oil and essence.
- Every machine shows from the outside when it is full, has no power or stands still.
- A workshop may have up to 200 machines.
- You can build a horse cart. Make a cart frame at the workbench, set it down, and bring the wood, wheels and fittings to it step by step.
- There are three: the farm cart, the pedlar's cart and the big dray.
- Lead a horse to the shafts and drive off, in eight directions, with wheels that turn. The cart rides faster on a road and slower with a heavy load.
- What lies on a cart can be seen from the outside. Only you can open your own cart.
- Hang up to three carts behind one horse. When one of them is stuck, all of them stop. You can take any cart off again.
- You can also pull one cart by hand, slowly.
- Carts wear out on the way. Mend them with planks and nails before they get slow.
- A hitching rail beside your house keeps a horse where you left it.

### The village and your friends

- Friends: ask another player to be friends. When they say yes, you see each other in a list with who plays now, whichever character they use. Anybody may say no in peace, and either of you can end it.
- Parties: up to five players can play together. Members of a party share the ore veins they work on and have a line of their own: `/party` or `/p`, then what you want to say.
- Press U, or the button in the player list, for friends and party. A line on the screen tells you when somebody asks you something.
- Letters. At a mailbox you write to any player by the name of one of their characters, or answer a letter. A stamp costs 20 bronze and the letter is there after ten minutes, also when they are not playing. Only they can read it.
- Post boxes stand on the village square and at the landings of Willowharbour, Bell Lake and Cinderwake. For your farm you can build a mailbox at the workbench: plain, red, blue or green. The flag goes up when something waits for you.
- Parcels go out at every post box, and at home they come out of your own mailbox.
- Express post: 5 silver more, and a letter or parcel is there in one minute.
- The village writes back: a thank you when you bring an order of the week, and a letter when something you gave for has been put up.
- You decide who may write to you: everybody, or friends only. And one button takes no more letters from somebody.
- Parcels go by the same post. Choose a friend and a stack from your bag and pay 1 silver. The parcel is there after ten minutes, also when your friend is not playing, and it waits as long as it has to. You can take a parcel back as long as nobody has taken it.
- The notice board on the square in Willowharbour can be read. Every day the village asks there for six things it is short of, and every week for two big ones: vegetables, preserves, meat and fish, metal, and goods from the workshop. Hand them over at the board and you are paid at once.
- What the village has little of pays more. When many people bring the same, its store fills up and it asks for something else, or pays less. The price of an order never changes while it hangs.
- Each player can bring every order once, whichever character does it. Nothing you could do before has changed.
- The notice board has a second page: what the village wishes for. Everybody pays together, from ten silver up. When a wish is paid, it stands in the village for good: roses, a birdbath, clipped yews, a flower cart, a flag mast.
- Who gives much gets a title, from Friend of the Village up to Benefactor. It stands on the board and in the window with friends. How much you gave, only you can see.
- Eight kinds of fish. Every season has its own, some bite only at night and trout only in the rain. They come beside the fish you know, on a good or a rare catch. All of them can be cooked, and the inn may ask for them on the notice board.
- Every such fish is weighed. The Angler's Notebook (general shop, or leather, paper and string at the workbench) says when each kind bites and keeps your heaviest one. It also names who caught the heaviest of all.
- A pool that comes back in another place now rolls anew. Before, the same pool gave the same person the same catch every time.
- Treasure maps: now and then one hangs on the line of somebody who fishes. Read it (F or click) and it tells you under which tree the cross is; a compass points there too. Take a shovel along.

### New places and rooms

- The older houses of Willowharbour have new rooms: the Willow Lantern, the smithy with its forge and bellows, the general store, the carpenter's and the furnisher's shops, the cottages and the farmhouse, the guild hall, the barn and the greenhouse. Everybody still lives and works where you know them.
- By day the light comes in through the windows. At night there are fires, lanterns and candles.
- Ada sells six new books of plans, with 50 pieces of furniture from these houses that you can make yourself.
- People of the village sit down now: on the chairs at the table for supper, in the wing chair by the fire, on the settle in the smithy.
- **A lodge in the old wood.** East of the oasis pond, where the pines stand closest, a trail from the beach now leads to a hall of logs with a lookout in the tall tree beside it. The door is open: there are three rooms, a long hearth, two sleeping hounds and lamps that burn day and night.
- **Plans: A Log Lodge.** The furnisher sells a book that teaches all thirty pieces of its furniture, from the long hearth to the stave rack.
- **A sunken court in the desert.** West of the southern hills a court of pale stone lies cut into the sand, with a stair down to its floor, two basins that ripple, lamps in the walls and trees full of ribbons at its rim. Its door is open: a hall of white columns and grey hangings, a fountain in the wall and candles that never go out.
- **Plans: Pale Stone Furniture.** The furnisher sells a book that teaches all eighteen pieces of its furniture, from the high-backed chair to the wall fountain.
- **The old drains of Willowharbour.** Two hatches stand open now, one on the quay and one beside the green. Rungs lead down into a brick tunnel with a channel of slow water, a dripping pipe, a rat and a few things on the ledge.
- **Plans: Things for a Cellar.** The furnisher sells a book that teaches a candle niche, a barrel, a crossed crate, a low bench, a coil of rope and a standing lantern.

### The sea

- **A packet ferry.** It sails to and fro between Willowharbour and the North Quay, day and night, by the same clock for everybody. Wait on the quay, pay 15 coins and ride with whoever else is aboard; no ship of your own is needed.
- **Take friends along.** Step up to a ship that lies still with somebody at the helm and go aboard: two on a sloop, four on a ketch, one on a smack or a cutter. On deck you may shoot and cast. If the helm is free, whoever is aboard can take it.
- **Buoys and a light.** Red and green buoys mark the deep water, and by night they blink. The lighthouse of Willowharbour turns its beam over the bay.
- **Life at sea.** Pods of dolphins leap by day, gulls wheel over fishing grounds and nets, flying fish glide over the water, whales rise and blow far out, and jellyfish glow by night. You hear them too: gulls, splashes, a bell on every buoy, and the ferry's bell as it leaves and comes in.
- **Goods adrift.** Barrels, crates and now and then a chest float on the open sea: sail over them and your crew hauls them aboard. Wrecks lie awash far out; stop beside one and dive for what is left.
- **The Sea Serpent.** After dark something hunts ships in the wide northern water. It circles, raises its head and rams along a line that you see beforehand: steer out of it, and it lies dazed for a while. Friends on deck can shoot it. If you only steer well it tires, dives and leaves something floating. A ram costs hull, and a hull that is gone means a ship that is gone; between fights your crew mends it. By day, or on the western way, you will not meet it.
- **Three new ships.** The Fishing Smack is small, lands at beaches and tows a net: sail ahead under half sail and fish come into the hold. The Trading Ketch is slow and steady and carries forty stacks; you see from the quay how full it is. The Mail Cutter is the fastest thing on the water and carries next to nothing.
- **Parts for your ship.** Copper Sheathing makes it faster, a Broad Rudder turns it quicker, a Storm Sail lets you keep all your canvas up in high waves, and a Stern Lantern lights the water at night. Stand at the helm with a part in your hand and use it. If the ship is lost, its parts come back to you with the cargo.
- **Fishing grounds.** At certain places of the sea the net fills more than twice as fast, each in its own seasons and hours of the day. The carpenter of Willowharbour sells ships and parts; all of them can also be built.
- The new ships, the net and the parts work with the new ship steering (Settings).
- Four wind streams lie on the open sea. You see them by brighter water, long streaks that all run one way and short waves along the edge. A ship that sails with one is up to 30 per cent faster.
- The far northern water runs high, most of all in rain and storm. A sloop is slower there, and in the worst of it her crew takes in the full sail.
- The waves you see and the wind that drives your ship now always come from the same side.
- The Sea Chart (240 at the village store by the harbour, or made at a workbench from a compass, ink and parchment) fills with the water you have sailed. The Harbour Road stands on it from the start. Sail another wind stream from end to end with ink and parchment on board and it is drawn in.
- A rowing boat keeps its slanted direction when you stop rowing; it no longer swings to the side with the key you lift last.

### Fighting and hiding

- Enemies now have levels. The number before their name, and its colour, tell you how they stand to you: grey is far below you, white is an even fight, orange and red are too strong, and a skull is far too strong.
- An enemy far above you sees you from further away, hits harder and hardly feels your blows. One far below you leaves you alone and teaches you nothing.
- Entering a land with levels shows its name and levels, with a skull if it is far too much for you.
- Now and then an ordinary enemy has more Health and a trick of its own. It has a word before its name, and better things on it.
- When you wake after a knockout, nothing with a level notices you for twenty seconds, unless you strike first.
- A beaten camp in a land with levels comes back as soon as nobody can see it, also while others are about.
- Enemies can learn new ways to fight: sweeps, rings, volleys, falling stones, leaps, ground that stays dangerous, shields and calls for help. The ground shows each blow before it lands, and it hits only where it was shown.
- Great enemies can change how they fight as the battle goes on.
- Enemies fight as groups: some come from the side, some keep their distance, some guard their place, and some run to their friends when they are hurt.
- Enemies can set you on fire, poison, chill, slow, root or frighten you. A small picture beside your Health shows what you have and for how long.
- Rocks and big stones now give cover in fights: a wave, a shout along the ground or a flying stone stops at them, and whoever stands behind is safe. What falls from above still finds you.
- At night the warning on the ground before an enemy strikes can be seen faintly through the dark.
- Three new beasts for the high ground: Moor Wolves that leap and howl to spur on the pack, the Tusker that charges in a straight line and is stunned for a moment when it runs into something, and the Crag Hurler that throws stones from afar and slams the ground when you come close.
- Three for the tall woods: the Web Spider throws a web that holds you and pounces, the Bark Walker sends roots along the ground and looks like a stump when it sleeps, and the Wild Stag runs you down unless a tree stops it.
- Three for the shore: the Shore Crab with its claw and its foam, Angry Bees, and an Old Boar that is a fight for several people. It lies down when it has had enough.
- Each one shows what it is about to do, sleeps, and drops something a trade uses.
- **A blow from behind has a movement of its own:** out of the low walk you draw back, step in and thrust, with any sword, dagger, mace or club.
- Strong enemies and guardians stagger from a blow out of hiding, but it never fells them. They have to be fought.
- **Enemies who can speak say what they think:** "What was that?" while they wonder, a cry when they see you, and a grumble when they give up.
- **The Smoked Glass:** a dark lens for your bag, from Harbour Provisions or your own workbench. While you walk low, a small eye over your head shows how well you are hidden.
- Bushes and tall grass rustle when you go in or come out, and less when you go slowly.

### Clothes and spells

- Clothes that belong together now form sets. Wear two, four or six pieces and they do more than each piece alone. The card of a piece shows how many you would wear and what the set gives.
- Winterhide, the first new set: hood, parka, mitts, trousers, boots and a wolf pelt, made of hide and wool at the workbench. It keeps you warm.
- Five more sets for the lands: Marsh Oilskin against poison, Ranger's Green for the woods, Dune Scale against the heat, Crystal Plate and Black Bulwark. Light, middle and heavy armour can be told apart at a glance.
- New clothes for every day and for feasts: shirts, jumpers, coats, dresses and skirts for anybody, hats, gloves, boots, shawls and scarves, and a basket, a satchel and a tool belt to wear. Each piece goes with each other.
- Dye Vats: colour the cloth and leather you wear, one part at a time, with red, blue and yellow dye, salt and ink. You see the result before you pay, and washing it out is free.
- What you wear against cold, heat and poison makes such a harm in a fight shorter and weaker.
- Fourteen new spells, written down in seven books of charms you can bind yourself: Warm Breeze, Calm, Hanging Lantern, Lifting Hand, Root Bridge, Fair Wind, Arrow Shell, Mist Veil, Stone Skin, Chain of Light, Mirror, Spirit Friend, Quake and Starfall.
- Nine spells can be copied onto scrolls that anybody may read once.
- Elements meet: cold freezes a wet enemy, lightning goes through it, and fire runs through tall grass for a few seconds. The grass stands again after it, and nothing that belongs to anybody burns.

### Lands to come: nobody can sail there yet

- A larger land can now lie beside the island, on the same sea: whoever sails over the line between them sees no line.
- Camps of enemies, places to wake after a defeat, climbing and horses work on such a land as on the island. Its camps sleep while nobody is there.
- New for the lands to come: everything a camp is made of. Log walls that join by themselves, gates, watch towers, tents and banners in four colours, a field kitchen, picket lines and troughs, pens, stores, stone throwers and signal fires. Walls, towers and machines can stand broken, half mended or whole.
- The ground of the lands to come stands and is planted, from a wood of trees that touch the clouds to a high moor of heather, wind and old stones. Nobody can sail there yet.
- The lands to come will not look the same twice: many kinds of trees in several shapes each (tall, broad, split, leaning, broken by the wind), rocks in twelve forms for each of eleven lands, heather, gorse, ferns, cotton grass and driftwood.
- A few big things to steer by in every land: piled rocks, stone arches one walks through, a hollow giant tree, a stone table, columns of dark rock and of ice, and the ribs of an old ship.
- New for the lands to come: rope bridges, a long stone bridge with a gatehouse, a broken bridge that masons mend, a pass between walls of snow, a tunnel, a ferry on a rope, a log over the rapids, a frozen river and a great gate. All of them can be crossed by everybody.
- White water that runs, ice along shores, mist in deep gorges, stones and thorns above high cliffs, and a few things one sees from far away: a frozen lighthouse, a ruined aqueduct, the bones of a giant, standing stones and a dead giant tree.
- New ways to get about in the lands to come: a rope to slide down on, balloons in three colours that rise and land, a cavern mouth with a rope ladder, and an old mine railway on wooden trestles with an engine, a hand car and a little halt.
- Places where a boat can land on a rough coast: a cove with a ledge, a shelf of ice and a black beach.
- More ways to get about in the lands to come: a lift on a rock wall, baskets on a level rope, stepping stones and drowned steps through still water, paths of dark rock and glass over fire, the stalk of a fallen giant mushroom, and a bridge made of light.
- New doors to walk through: a toll arch, a cave under the roots of a tree, and an old chimney that is still hot.
- Something to remember in every part of the lands to come: the biggest tree there is, a tree on legs, a web as wide as a barn door, nests as wide as wagons, old mounds in the heather, a birch that leans over a lake, a sunk mill, pillars in the desert, bells of mushroom, swans of stone, chimneys that look out of the snow, and more.
- Fallen trunks, great roots, thorns, heather, dry stone walls, ditches and more close the ways nobody can go through in the lands to come.
- Twelve more kinds of trees and twenty-five more kinds of plants for the lands to come, each in several shapes: palms, a fig on its own roots, rowans full of berries, foxgloves, cactuses, frozen grass, and some that glow at night.
- Drifts of white and yellow flowers, puddles, shells and weed along the high water line, and old trees cut back to their heads. In every other land something else lies on the ground: needles and cones, fallen leaves, rings of little mushrooms, ripples in the sand, prints in the snow.
- A hundred and eighty small things to come upon by the ways of the lands to come: nets hung up to dry, a well with a cup on a chain, a beast of chalk on a hill, a tree bent into a gate, a frog on a sign post, a snail of stone with a crown of moss, a door like a slice of cheese, a cart full of jars, a warm iron bench, a snow man, a table with one warm plate, a house of driftwood, and many more.

### Speed

- Steering a ship no longer makes the world slow for everybody: each order at the helm used to look at the whole map.
- After a jump across the island the ground around you is painted first, and what lies outside the screen after it.
- Coming back to the world takes a few seconds instead of up to twenty, and it no longer flickers between the world and the loading screen.
- Developer Mode opens at once after the page was reloaded. Before, it could say for half a minute that the game was still open in another window.

### For authors and releases

- The map can be published from inside the game. In Developer Mode the button says Publish instead of Draft only; a map can be named and a former one brought back there too. In twelve tries on a copy of the island the world stood still for 0.23 seconds at most.
- Developer Mode now holds almost everything of the game: shops and prices, loot, enemies, animals, crops, machines, things, magic, travel speeds, rooms and names, beside the people, talk, quests and items it had before.
- In Developer Mode you point at somebody or at an animal and choose what of it to change. "Publish and return" sends it to everybody and puts you back into the game, and "Undo it" takes it back with one press.
- Going in and out of Developer Mode takes a moment only, and everything is as you left it.
- Quests can ask for more now: mend or load a thing in several steps, fill a store together with all other players, drive animals off, take something without being noticed, and hold a place for a time.
- Quests can remember how well you stand with two sides that do not get on.
- Your records count the animals you drove off, and how often an enemy noticed you.
- Somebody of a quest can walk along with you.
- A part of a land can now have its own range of levels, which larger lands will need.
- The first three lands of the north are written, with 32 people, 42 places and 60 quests. They wait for their ground.
- The world takes lands of up to 256 MB in one publication, and holds up to 192 MB of an author's chunks that wait for it.
- A new land beside the island goes live in short steps, so the world hardly waits for it.
- For authors: building the pictures takes well under half the work it did. After a small change only the pages that changed are compressed.

## Root 0.110.0 / Game 0.82.0 / World 0.57.0 / Sim 0.60.0 / Engine 0.51.0 / Assets 0.49.0 / UI 0.74.0 / Studio 0.36.0 — A new book, homes to come back to, and rivers that fall

### Your book

- **All five pages of your book are drawn anew,** in the same book, the same size and the same place: Character, Looks, Skills, Quests and Records.
- **Character** shows you in the mirror between the things you wear, with your best profession below your name. Beside it stand health, mana and vigour, your attributes, all five professions with their level and the points that wait, and every effect with the time it still lasts. Press a profession to open its tree.
- **Skills is a page of the book now,** no longer a window of its own. The trees keep their painted lands. They open so near that every name can be read; drag them to look around, zoom with the wheel or two fingers, and press All to see the whole tree. The magnifying glass finds a skill in any tree. A green number on the star tab says how many points wait to be spent.
- **Quests** puts what is ready to hand in on top, then the quests you follow, then the rest. A quest begins with what to do next. Pin and Unpin are now called Follow and Stop following. Finished quests stand behind a tab of their own, with how long ago you handed them in.
- **Records** has medals of bronze, silver and gold for the milestones you reach. You see what you won lately, what you are close to, and at every record how far it is to the next medal. If you have only just begun, three first medals are put forward to go after. Counters that only matter to the house, such as how often you signed in, are no longer listed.
- On a phone every page is one tall page with buttons as big as a finger. With keys or a gamepad you reach everything, and Home and End jump to the ends of a list.
- **Looks has a page of its own in your book,** on the tab with your own face: Body, Hair, Face and Clothes, with a picture for every choice, a big figure that turns, a box to see it with or without your gear, Random, and Undo all, which goes back to how you looked when you opened the book. Nothing on it scrolls, also on a phone.
- The arrow keys walk over the pictures, Page Up and Page Down or the shoulder buttons of a gamepad change between Body, Hair, Face and Clothes.
- Every hairstyle stands whole in its picture, buns and ponytails too, and the pictures of a page always change from coarse to fine together.
- People no longer stay coarse for good on devices with little memory for pictures.
- Changing hair, skin, colour or clothes in the character book no longer flicks the figure back to a default person while new drawings load; the old look stays in the book, in the world and in the small portrait until the new look is ready, then switches in one frame.
- Each skill tree remembers its place while the book is open, and keys or a gamepad bring the chosen skill into view.

### Homes for Marlow, Bob and Fin

- Marlow's tent is a real tent inside: canvas on poles with a ridge, daylight through the open flap, trodden earth under a rug, a camp bed, the books, the table and tools for trade. The way out is the flap; there is no house door any more.
- Bob's farmhouse and Fin's hut can be entered. Bob has a farm kitchen with a hearth and a chamber beside it, Fin one room with a bunk, nets, rods and a stove.
- Marlow, Bob and Fin sleep at home now, a few steps from their work, and no longer cross the water to bed. Their rooms in Willowharbour stay, for guests.
- Rooms can have hours: windows and an open flap give light by day, lamps by night, and it is darker at night in these three homes.
- 34 new pieces of furniture for a tent, a farm and a hut can be built at the workbench. The Willowharbour furnisher sells the three books of plans.

### Rivers, boats and animals

- Waterfalls belong to their river now: the water darkens and runs faster before it bends over the edge, falls in the colours of that river, and its foam thins out into ripples below. This holds for every width of river and every height of cliff.
- The rowing boat has a picture of its own for each of the eight ways it steers, empty and rowed, with whoever rows it on the middle thwart. The stroke is longer and calmer, and the ripples round it have the colours of the river instead of bright blue.
- Red, blue, green and black rowing boats can lie on the water on the slant, in four directions.
- Ducks, swans and capybaras lie in the river with a waterline, their shade and thin ripples, instead of in a bright blue ring.
- Rowing boats go slower than before, at about two thirds of the old speed. Sea Legs, horses and sailing ships are as they were.
- Three blows with a woodcutting axe break an empty rowing boat that is yours or nobody's, and you get the boat back as an item. Boats with somebody in them and boats of other players stay whole.
- Ducks and swans paddle while they swim and sleep on the water; until now they swam asleep and slept as if on land.
- Land animals and resting horses no longer stand in rivers. After a change of the map, the world leads them to dry ground once (BUG-224).

### Fine things to make

- **Twenty-four fine things:** goblets, candlesticks, rings, a brooch, silver for the table, small paintings, a clock,
  glass and porcelain and more, each with a picture of its own. Twenty can be made at the anvil or the workbench
  with Marlow's book. All of them sell well, and none is worth more than what goes into it.
- Four moonwort plants that the new pine wood had closed in grow at its edge again, where they can be reached.

### The world

- A new character always begins on open ground. The start places were chosen for the first map of the island, and one of them now lies inside a new house.
- A world that has no map yet lets its first players in again.
- Farmer Jane's grave is drawn once and no longer throws two shadows (BUG-007).

### Speed

- The game starts with less waiting: its code is about a fifth smaller to download, and the item and recipe lists are prepared once instead of four times.
- The map editor and map releases work out a changed map faster: walls and cliffs about 40 times, the ground about 5 times. The result is the same to the byte.

### For authors and releases

- Prepared embedded Developer Mode map publishing for worker repainting (keeping `DEVELOPER_MAP_PUBLISHING = false` until the private-world verification passes): enabled `repaint: true` in the embedded frame, enforced the 4 MiB `CHUNK_MANIFEST_MAX_LENGTH` check inside the publication worker before staging/upload, and added plain-language refusal messages naming the affected tile area for changed painted forest squares.
- Publishing a map again after a try that failed an hour ago no longer loses chunks that were handed in the first time.
- Publishing a map, or bringing a former one back, no longer makes the whole world stand still for several seconds. Everybody can keep walking meanwhile.
- When a map cannot be published because a painted forest was changed, the map editor now says so within seconds, before it lays out and paints the island.

## Root 0.109.0 / Game 0.81.0 / World 0.56.0 / Sim 0.59.0 / Engine 0.50.0 / Assets 0.48.0 / UI 0.73.0 / Studio 0.35.0 — A longer day, recorded music, and houses to visit

### New places on the main island

- Farmer Bob's farmstead on the main island is rebuilt with its farmhouse, barn on the raised northern shelf, fenced orchard and garden, root cellar, well, hen house, beehives, washing line, mug table, milk cart and timber entrance gate.
- Fisherman Fin's camp by the lake gets its timber dock stretching out over the water with bollards and quay lamps, Fin's hut and lake finds, fish racks, upturned boat, ferry bell and moored ferry, a terraced ruin overlooking the lake with its bell frame, lily pads and cattails, and the ruined tower out in the lake.
- Dense woods stand behind Bob's farm, beside its road and around Fin's lake, up to the beach. Nobody walks through them; the roads and the way behind the lake stay open.
- Carts have worn their tracks into the roads to the farm and the dock, old stones lie under the water of the lake, and at night the farmhouse and the barn light the ground before their doors.
- The Farmers' Union hall, stone yard, public weighbridge, fenced trial garden and cart road now stand south-west of the Middle Stone on the main island, with lit windows and lanterns at night.
- The hall gateway opens into the Farmers' Union hall, office and seed room for every visitor and returns them to the doorstep outside.
- The woods of the main island no longer hide wild trees and stones inside them.
- White picket fences are white on their sides too: the posts no longer shade one another.
- Added the country house grounds east of the river on the main island: tall dark stone walls with an open iron gate and gatehouse, a winding cobble drive through dark pine woods, the country house and forecourt, stables, chapel, kitchen garden and pond.
- Opened the country house on the main island: Entrance Hall, Great Hall, Dining Room, Library, Music Room, and Winter Garden, connected through the front door and interior doorways.
- Quench on Cinderwake has its first building: the Ashguard Hall. A dark basalt hall with a watch fire on its tower, a paved yard with braziers, a notice board, straw men and a grindstone, and a training ring with stone seats behind it. Go in through the front door: the contract board, the ember pit and the long table, beds on the left, the store on the right. At night the fires and lamps burn.
- The safe ground of Cinderwake's landing now covers the town as well. It ends at the torches of the upper gate; from the first tile of the bridge on you are on your own again.
- Ore no longer stands or comes back on paved yards and other ground that people have built on.

### The longer day

- A game day now lasts 46 real minutes, a season lasts 3 days (12 days a year), and the lunar cycle lasts 9.5 days.
- More daylight in spring, autumn (05:00–20:00) and winter (07:00–19:00); summer stays 05:00–21:00, and nights remain just as dark. Streetlamps, lit windows, and campfires follow seasonal sunrise and sunset.
- Everything that grows, brews, regrows, cools down, or was limited "once a day" for players keeps its real-time duration (15 real minutes, 5 minutes for wild Moonwort and Graveroot); skill, help, and refusal wording now states real time. Harvest Moon still lasts a full season.
- Villagers live by the slower day: one night's sleep, three inn meals a day (breakfast, midday, and supper), three daily pay tranches up to 24 bronze a day, three village farm jobs a day, and shops open from 07:00 to 21:00.
- The wind now turns three times a day (06:00, 14:00, 22:00) and the Weather Glass shows all three turns; the rain calendar switches smoothly to 5 rain days per 12-day year.

### Music

- Ten recorded pieces play on the title screen, in the camp, in Willowharbour, outdoors by day and by night, on the farm, in houses, in the Delve, under full sail on the open sea and in the fight with the cavern guardian. They fade softly into one another. If a recording cannot load, the earlier music plays.

### Boats

- You get off a boat only where a boat can land: at a beach, a flat bank or a dock right beside it. Nobody climbs from a boat onto rocks or cliffs any more. Before you press E the game shows whether you can get off, and if not, why.
- Large ships land people at docks. Everywhere else you drop anchor and press E: the ship puts out its rowing boat and waits for you. Row back to it and press E to climb aboard. Nobody else can take the ship or the boat while you are ashore.
- A boat goes into the water from a landing too, if you can walk to one. If your boat sinks, you come ashore at the nearest landing. If it was the boat of your ship, you are pulled back aboard.
- The map editor shows landings in green in the collision view.

### Scenes

- A stage of a quest can have a scene. It begins when its player comes near, and each way it ends can lead the quest somewhere else.
- Private quest scenes can now fade or wipe the screen, show black bars, change colour tone, soften or blur the picture, add a soft flash, shake the ground, pan or zoom the camera, show title words, and hold the player safely still.
- The map, tool bar and health bars hide automatically while a scene holds the player, covers the screen or shows black bars, and return on their own as soon as it ends, breaks off or disconnects.
- Scenes that hold the player cannot be skipped on the first viewing, can always be skipped on a second viewing, never hold for more than 30 seconds without a question, do not start while an enemy is nearby, and keep the player safe from harm while held or in the dark.
- Added a **Reduced motion** toggle in Accessibility settings that turns off screen shaking, flashing, sudden camera sweeps and wipes.

### Made ready, not switched on yet

- Guilds: the world can keep membership, ranks and standing for each character, and quests can ask for them. No guild has opened yet.
- Spell pages: the grimoire window, finding, mending and binding pages, and casting from a carried grimoire. Until the first pages lie in the world, grimoires and pouches open as before.
- Gathered the rules for what a player may do on the island, in villages, on farms, in houses, in cellars, in caves and indoors into one data table; nothing changes for players yet.

### Mended

- You climb the ladder of a cellar also when you stand right against its wall.
- Farms keep the natural ramps and side trails of the island instead of plain stairs.
- Press E before the closed door in the cellar of the mage tower and you read that it is shut.
- E opens the door, calls the ferry or talks to the person in front of you, also when another player stands beside it, instead of offering a trade.
- The first change to Dynamic lighting no longer makes the picture stand still for a moment.
- Shadows of things lying on the ground stay dark in the light of a lamp.
- A double click while quenching at the anvil no longer shows a false error, and the numbers of Chain Lightning appear one after the other.
- The orc peon, chief and grunt and the skeleton swordsman are cut from their sheets at the right size, so their moves look right.
- Patches of rocky cave floor have the right corners.
- A swimming capybara no longer stands in a blue square, and it has its icon.

### Studio and tools

- Studio's map editor gains the Houses job: paint stone walls and slate roofs from corner to corner or freely, hang doors, windows, gables and chimneys, place either ready-made house whole, erase cleanly, and undo each stroke in one step.
- Studio gains the Rooms page for planned indoor spaces: preview rooms by day and by night, edit outlines, wall and floor patterns, furniture, lamps, doors and dark rooms, with live plain-word checks before publishing.
- Studio: a page for the scenes of a quest. The real place, a line of moments under it, and everything about what is chosen beside it. Scenes play in Studio with every answer and with silence.
- Studio inside the game (F4) has the Quests page. "Try it in the game" plays a scene at its real place from the chosen moment, only for whoever wrote it, and brings them back to where they stood. Nothing of a trial counts.
- Things that an admin put into the world belong to the world, not to a player, and can be dragged on the map.
- The groups of things on the map editor show a real picture; loading and missing pictures look different, and a picture that failed to load is tried again.
- For whoever publishes a map: a step of a release map is made again only when something it plans around has changed, no longer because an animal took a step or a crop grew.
- Pictures in the Tile Editor stay inside their buttons, the Quest Editor shows the whole quest giver, and bees no longer show as orange squares.
- Admins can start a quest for a player who does not have it yet.
- No fine lines on the shelf of Cinderwake at zoom levels in between.
- The trial player of a new map walks through the open middle of bridges and waits longer before it says it is stuck.
- The world takes maps with a larger list of pieces: the limit of the chunk manifest is now 4 MiB in one place, and the trial run of a release map says how full it is.
- Publishing a new map waits two minutes for people and horses to walk on before it makes the map again around them.
- The undo of a release map in the folder of its publication brings the pictures back too; it stopped before them.
- Publishing a map with new woods no longer stops at a wild tree that stands where a trunk at the edge of a wood is painted: that tree goes, like those inside the wood.

### Found while playing on 25 December

- Arrows and sling stones are as dark at night as the ground around them, and lamps light them. You can lose them in the dark now. A burning arrow still glows.
- An arrow leaves the bow once and flies in one smooth line to where it lands. It no longer jumps back to the bow and starts again.
- The dark edge of what you can see glides with you while you walk. It used to jump in steps of twelve screen pixels.
- Animals that notice you show no golden question mark any more. It looked like a quest to hand in. They still lift their heads and turn to you.
- The names over people who stand together no longer cover each other. Your own name stays nearest to you.
- Rocks on the edge of a cliff are no longer drawn over tracks, carts and belts beside them.
- The light of the lamps on the terrace of the mage tower no longer ends in hard black edges at flowers and planters.

## Root 0.108.0 / Game 0.80.0 / World 0.55.0 / Sim 0.58.0 / Engine 0.49.0 / Assets 0.47.0 / UI 0.72.0 / Studio 0.34.0 — The mage tower, dense woods and black shores

### New places on the islands

- The mage tower stands on its hill on the main island, with its yard, its lit windows and a tall dark forest behind it. Everybody can walk up, go in at the door and visit all five floors.
- Stairs of better stone show over the plain steps below them, and the door of the delve stays at the foot of its hill when the hill behind it is cut.
- The main island has its first dense woods: dark pines behind the tower hill and to its east, five mixed woods with thin paths below the crowns, and in the south-east old giants in several blocks with wide open ways and glades between them. Wild trees on the open ways step aside, herds keep a clearing around their home, and no animal is walled in.
- The painter knows the old dark forest: giants with huge trunks, pines and grey dead trees between them.
- The desert on the main island has its red wall: six steps high, seen from far, with no way up. Nobody climbs it, with or without a rope.
- The two oases of the main island have sandy shores and dry grass around them.
- The quarry hill has its four-step cut wall with winding ramps, and the open moor has its five-step head of rock with a winding trail to the top.
- Bushes and tall grass you can step into to stay out of sight are placed across the main island at the edges of woods, water and ways.
- A small timber jetty lies on the north coast of the main island, so that whoever comes home in a sloop can get off there.
- A new shore of black sand lies open to boats, with wet sand along the waterline and basalt sea stacks rising out of the water.
- The old brown sea stacks are replaced by grey basalt stacks without the bright blue ring in the water.
- The river of Willowharbour has real bridges now: stone where the brick road and the cobbled road cross, oak on the two dirt roads. They reach from bank to bank, have railings on both sides, and their lanterns light up at night.
- The map tool has a new job, Bridges: draw from bank to bank, or press once on the river, and a stone or oak bridge fits itself between the banks. The stone matches the place, the width follows the road, and lanterns can be left out.
- The quay arm of Willowharbour that was made of old bridge pieces is a timber jetty now, like the ones beside it: piles in front, a lamp at the end and two posts for boats.
- Light burns behind the windows of Willowharbour's houses in the evening, in the fisherman's hut, Ada's workshop and the mill too, and falls on the ground before them. Every house keeps its own hours: the shop and workshop close early, the inn sits up until two.
- The small things of the ground are drawn anew: every ore with a shape of its own, so you can tell copper from gold without looking at the colour, cut and pure pieces, loose stone, mossy and desert rocks, the boulders by the harbour, tulips and meadow flowers, mushrooms, grass tufts, stump, fallen log and emberglass. They now match the ground and the cliffs; sizes, places and what blocks your way stay the same.

### Benches, building and farms

- The Bookbinder's Bench: a press, a sewing frame and a pot of glue, built at a workbench. It makes paper from fiber, glue from bones and coal, and ink from coal with glue or pond slime.
- Digging with a shovel in the shallow edge of ponds and streams now brings up small amounts of pond slime alongside clay.
- Ink can be made at last, so the landscape painting, blue rug, blue tonic bottle and potted bluebells can be built.
- Nine pieces of tower furniture take ink where they took coal, and the two bookcases and the notice board take paper instead of parchment.
- The Saddler's Bench, built at a workbench, sews a Spell Pouch from two leather and a string.
- The Spell Pouch is a twelve-slot pouch that opens beside your backpack and holds only made spell ingredients (up to 99 per slot; raw herbs stay in your bag).
- Spells draw ingredients from a carried Spell Pouch before your bag, and the spell bar counts what lies in your pouches.
- Furniture sets with a book of plans (tower, dark pieces, rustic, townhouse, and the weather glass) now require reading their plans before making them at the bench; pieces already placed or stored stay usable and recipes already learnt stay learnt.
- Locked recipes at the bench now name the book of plans and who sells it.
- Trade benches now show your trade book tally for each trade, the workbench notes when a recipe carries the first-piece experience bonus, and making beams at a Sawbench awards Woodwork experience.
- Walls, fences, hedges and gates now always return the whole piece when taken away in Build mode, even after five minutes.
- Visitors without a farm role can now open and shut player-built gates from the inside (or from either side when the wall does not close anything in), while gates stay shut from the outside.
- Felled tree stumps now wait to grow back while a chest, furniture, field, beehive, stairs, machinery, or player occupies their tile, and sprout once the tile is clear.

### Interface and sound

- **Smooth letters** in Settings → Interface lets you choose Off, Light or Full (starting on Full), saved on your device and applied at once across HUD, windows, chat, speech bubbles, names over heads, camp, sign-in and Studio. Upright and level strokes stay sharp while slants and curves are softened, without changing line widths or thickening letter outlines.
- **Auto interface size** now picks the nearest even size that fits your screen and steps cleanly between even sizes while you resize the window, without flickering between two sizes at a boundary.
- Hear oak and stone underfoot, rain on the roof and insects on summer evenings. Sails, anchors, gates, carts and farm tools have their own quieter sounds.
- Hear one hoofbeat per stride, softer low steps and the ground under your boots. Sails, anchors, climbing, seats, the spyglass and ovens have sound. Rain and machinery fade when you leave.
- Phone thumb controls now reposition when extra homestead shortcuts (workshop and railway) appear or disappear, keeping the buttons clear of the hotbar.
- Rooms can stay dark until your character has been in them. Each character remembers their own, also after leaving the game; people and things in a dark room cannot be seen, and the small map leaves the room out. No place in the game does this yet: whoever draws one switches it on with `dark` in the plan of its rooms.

### Mended

- The ferry at Bell Lake now lets players leave and arrive properly on Fin's dock instead of refusing every trip, and ferries, portals, and rescue points place your character's feet squarely inside the arrival tile rather than against its northern edge.
- Pick-up prompts for gatherable resources (such as pebbles and herbs) now use the same tile-center pickup radius as the server, so nothing out of reach is offered.
- Passive chat and world messages now draw behind an open farm deed sheet instead of covering its text.
- Other players who teleport or jump now stand cleanly at their landing spot instead of drifting past it while standing still.
- The Studio Players page now explains short reasons in plain words instead of showing `admin_invalid_reason`, and displays skill tracks in a readable table with name, level, and points instead of raw JSON.

### Studio and tools

- Studio is now called **Vespertine Studio** everywhere you read its name (browser tab, page headings, loading card, sign-in and in-game links). Its web address (`cellar.dastari.net`) stays the same.
- Studio: a page with every name of the game in one list: people, creatures, items, places and regions. Find a name, type another one, and see every text as it will read. The page warns when a name is worn out, taken already or easily mixed up with another one. A new name can be undone or put back, and goes live like every other change.
- Studio: after a new name the page of names shows which texts say he or she of that person, so that somebody reads them again.
- The texts of the game no longer spell the names of people. They point at the person, so a new name for somebody shows in every talk, quest, letter and notice at once. Every text reads exactly as before. A check fails when somebody types a person's name into a text again.
- Studio: you still see and type plain names. Studio keeps them as links when it saves. Somebody whose name has more than one word, such as Farmer Bob, has a field for what people call them.
- Direct links and page reloads on Studio Operate and Observe tools now wait for the account role and open the requested tool instead of falling back to the Map Editor.
- Resizing the browser window in Studio now resizes the canvas to fill the window in both directions instead of staying at its opening size.
- Offline Hearth map export now rejects existing output directories before loading assets or composing the map, and caches repeated asset lookups during export.

## Root 0.107.0 / Game 0.79.0 / World 0.54.0 / Sim 0.57.0 / Engine 0.48.0 / Assets 0.46.0 / UI 0.71.0 / Studio 0.33.0 — Vespertine: a new name, farms on the land, a new sea

### The name and the interface

- The game is called **Vespertine** now, *of the evening*. The sign-in screen and the camp show the new name in moonlit letters, the moon stands lower behind the pines, and tab, phone icon and start pictures have a sign of their own.
- While the game loads, only the logo, the bar and the per cent are shown. Words come when something went wrong or takes long.
- Whoever has the game on the home screen of an iPhone or iPad keeps the old icon and name there until they add it again; everywhere else they change by themselves after the update. Characters, settings and the address stay as they were.
- New frames for you and your target: a round portrait with the bars beside it and numbers on the health bar. Vigour runs round your portrait and hunger is a small bowl at its foot. The rim and a small sign tell an enemy, a guardian, a friend, an animal and a thing apart.
- Your effects stand above your frame and show the time they have left. A good one has a golden rim, a harmful one a red rim.
- The frame of another player no longer shows a full health bar: the game does not know their health.
- The minimap is round. The name of the place, the time and the number of players stand under it, and the moon sits at its rim. Press the map to fold it away.
- What the map can do now depends on what you carry. A Pocket Compass adds arrows to your followed quests, to your farm and, below ground, to the way out. A Field Map remembers the ground you have seen and brings the zoom and the large map. Both work from the bag.
- The time and the date show only while you wear a Watch, or where a clock stands in the room. The moon shows for everyone.
- On a phone the followed quests stand under the map and no longer cover your character.
- The bar at the bottom now changes to your spell bars: press the key beside 1, turn the wheel with Ctrl held, or press the arrows at its end. Spells have their own three bars of ten and no longer take room from your tools.
- In Settings, under Interface, you can keep the item bar and a spell bar in view together on a wide screen.
- The camp tells in which part of the land each character stands, such as The Quays, and no longer says "Orchard Island". Where the land has no name it says nothing.
- The flag at the top left no longer says "Overworld". Where the land has no name there is no flag.
- Interface: no more stray lines under pictures such as plus and minus in the shop, and no more thin gaps between pieces of a window. Every picture, fill and line now lands on whole pixels of your screen, at every window size, browser zoom and interface size.
- Interface: the magnifier stands fully inside its field and in line with the text, in the shop, the bags, the recipe book and the skills.
- Search: a click on the magnifier of a bag or a hold lets you type at once. The letters no longer open other windows.
- Holding Ctrl and turning the wheel over a trade, a talk or shop, the list of players, the build list, the chat or your followed quests now scrolls that list. The bar turns only over the world and over the bar itself.
- You can open a pouch without wearing it. Click a quiver with the right button, or choose **Open** on a phone and tap it: its window opens beside the backpack, and on an upright phone in the place of the equipment. It takes arrows and bolts, and a bow shoots with the arrows in it once the loose ones are used up. The item text says what lies in a pouch and what it takes.
- Every store has the same slots now, with search and sort: backpack, pouch, chest, hearth stash, barrel, ship's hold, freight car, and the bag beside a machine. Small ones show both as two round buttons. A store with more places than fit scrolls, and nothing goes past the edge of the screen. A ship's hold shows six places in a row where there is room.
- What lies in a pouch you carry counts as yours: a quest or an order that asks for arrows finds those in your quiver and takes them from there, and a bench works with them. The loose ones are always used first.
- You can look into a filled chest or barrel that stands in your ship or your freight car. In the ship's hold open it like a pouch, in a freight car press it: a window shows what is inside, only to look at. **Take in my arms** takes it off with everything in it. With a chest or a barrel in the arms, **E** beside your own ship or freight car loads it.
- How long a crop, a fruit tree or a machine still takes is now shown to whoever wears a Watch, and in a room with a clock. Without one you still see that it grows, works or is ready, the stage and the bar. On open ground, in the garden and in the cellar only the Watch counts. Soil Whisperer without a Watch tells how wet the soil is as a share.

### Farms on the land, power and rails

- A new farm is now a piece of the island itself. Hold a homestead deed and point at the land: the deed draws the place, says what the land gives, and says why when no farm can lie there. Press F and the land is yours, with its cliffs, water, trees and ground.
- Press E on the land of a farm to enter it, or to visit it when it is somebody else's. Walk out over any side to be back where you came from. On the island everybody can still walk over the land.
- Wooden and stone stairs lead up the cliffs of your own farm. Taking one down gives all its material back.
- Farms that exist already stay exactly as they are.
- A visitor who tries to farm on somebody else's land now reads that only the owner farms it.
- F at the gate of a farm opens and closes it whatever tool is in your hand. Before, F swung the axe there although the hint offered the gate.
- On a farm on the land of the island the hint at the house door says what the key does: open the farm to visitors, or close it.
- On a phone or in a low window the Build menu folds up after you choose something, so the tiles around you are free to build on. "Change selection" opens it again.
- A friend who builds on your farm can open the Build menu there even when they have a farm of their own. The list of players shows roles only for the farm they belong to, and knows a helper whichever character they play.
- You get on and off a train only at the height you stand on. Before, getting off at the foot of a cliff could put you on top of it. Where there is no room beside the car, you step onto the track before or behind it, and the game says why when you cannot get on or off. A freight car takes and gives goods only at its own height too, by hand and at a loader or hopper; over a cliff goods go with a chute or a bucket lift.
- On farms with cliffs, rails, trains, machines, belts and ropes stand at the right height on a hill. No track crosses the edge of a hill, and the game says so when you try.
- On those farms a chute slides goods down a cliff by itself, and a bucket lift takes them up with turning power at its foot. Both cost more the higher the cliff is. They are in the build list only on a farm that has a cliff.
- The numbers of turning power are four times what they were, so that weaker and stronger shafts have room between them. A water wheel gives 16, a steam engine 32 and a storm jar 8; a mill, sawmill and press need 8. The crusher asks for only 10, so more of them run on one engine. No workshop gets slower.
- Turning power crosses water now. A shaft trestle carries it over a brook of up to four tiles, and a rowing boat passes below. A Rope Drive carries it up to 24 tiles at any angle, over rivers, paths and fields. Choose one end and then the other.
- The list of parts to build stays where you scrolled it when the words above it change, in the workshop and in the railway menu.
- Right after you build a part, the menu no longer says that another machine occupies the tile.
- A long Rope Drive can be built by touch: choose the first wheel, close the menu, walk to the other end and open the menu again. The first wheel stays.
- You can get on a minecart from its south side too. Your own feet were in the way before.
- Track or a cart that is out of reach now says so. Before, it said that the car or your bag might be full.

### Food, wine and shops

- Good dishes. Build a Bread Oven at a workbench (bricks, stone and an iron plate). Two wheat make flour; two flour and salt make dough (Nell sells salt now). In the oven they become Hearty Stew, Meat Pie, Vegetable Pie, Fruit Tart and Fish Pie. Each helps you for an hour: more Health, more Vigour, a fifth less hunger from effort, Mana that comes back faster, or luck with the fishing rod.
- You can have one meal and one drink at a time. If both help with the same thing, only the stronger one counts. In the Delve a meal works at half strength.
- A good dish sells for 9 silver. The first three of each kind in a day sell at the full price.
- Some villagers pay extra. Mara wants another dish every day and two bottles of wine for the inn, Nell a dish for the kitchen, and Tavi six bottles of one kind each week for a foreign ship. Their Sell window shows what they want and how much more they pay. What you bring them does not fill the shops.
- Shops get full. The first goods of a day sell at the full price, the next at half, then a quarter, then a tenth. Twenty hours after your first sale the shops are hungry again. Wine and bottles count together; everything else counts for each kind of goods alone, and only large sales reach the limit. The Sell window shows how many sell at which price and when the shops are hungry again. Village orders always pay their full price.
- The Estate Bottles you have today are spared: they always sell at the full price and never fill a shop.
- Wine you can drink. Six cherries, peaches, grapes, apples or pears in a Fermentation Cask become a bottle of wine. Put the bottle back into the cask and it becomes Fine Wine, and once more Select Wine. Each fruit helps in its own way: cherry for attack, peach for health, grape for mana, apple for running, pear for work. A bottle lasts 90 to 150 minutes. You can have one drink at a time, and tea counts as one. In the Delve a drink works at half strength.
- Better wine sells for more, and the Vintage upgrade of your cellar raises the price of every wine. The shops then take fewer bottles a day at the full price.
- A good dish can be eaten when you are not hungry, so its hours of help are never out of reach.
- The bench says how much a recipe really needs: 2 wheat for flour, 2 flour for dough.
- On an upright phone the Sell window shows the goods above the bag, so every slot is on the screen.
- Willowharbour's work list no longer covers the bag while you trade, wishes read "Wants 2 vegetable pies", and an empty cask says that it also ages wine.
- A job on the work board says how many minutes are left for it.

### Climbing, hiding and enemies

- Everybody can climb down any wall, without harm: push against its edge for half a second. It takes a second for each step.
- Climbing and the low walk have pictures of their own. A climber is seen from behind or from the side and goes up hand over hand; the shield is on the back and a lantern hangs at the belt. Who walks low bends the knees and keeps the lantern or a drawn bow in front. They show as soon as climbing and hiding are in the game.
- Cliff Climber climbs instead of leaping: push against a wall of up to as many steps as you have ranks.
- New: the climbing rope, made at the workbench from three ropes and an iron bar. Throw it up a wall of up to three steps, or let it down from an edge up to eight steps high (F). Everybody may climb it. It hangs until you take it back (E). You can have one hanging, or two with one rank of Cliff Climber; hanging another brings the oldest back into your bag.
- Climbing takes strength. How high you can throw a climbing rope depends on your Dexterity: two steps for a new player, more with training. Every step up a wall costs Vigour, less with Dexterity and Constitution, and none comes back while you hang there. If it does not last, you slide back to the foot unhurt. The hint at the wall tells you beforehand. Climbing down stays free.
- **Ropes and strength:** the hint at a wall that says how high it is and whether you would tire shows also when something else lies within reach, such as your own rope. Where a rope hangs already, you are not asked to throw another one.
- You can walk low: tap T to switch it, or hold T for as long as you need it. On a phone or tablet, tap the middle of the thumb pad. You go at half your pace and make hardly a sound. Running stands you up, and nobody walks low on a mount or with their arms full.
- Frogs, mice, swans and vultures notice you now. They look ahead of them and listen all round. First they stop and lift their head; if they still see you a moment later, they flee. In the dark, bent low, in the rain or standing still you get much nearer. A lantern in your hand gives you away.
- Walking low in the dark hides you, and you can see how well: your colours sink into night blue, a thin cold line stays round you and smoke lies at your feet. Other players see somebody who hides only faintly, and without a name.
- You can walk into some bushes and into some tall grass. Nothing stops you. A bush covers you even when you stand; tall grass covers you only when you walk low. Leaves rustle for a moment when you step in, and whoever is close hears it.
- `--change hides` of `scripts/willowharbour-village/publish.ts` sets about seventy of these plants on the main island, at the edge of woods, water and ways.
- Enemies of a camp look and listen now. They see ahead of them and hear all round, and they turn their heads: listen for the foot that scrapes just before. A `?` stands over whoever wonders, a `!` over whoever has noticed you. The guardian of the brazier is awake as ever.
- Whoever notices you calls out, and those near enough to hear it come as well. Hide, and they search where they lost you; after a minute they give up.
- The first blow from behind, out of the low walk and at somebody who has not noticed you, does three times the damage, twice to leaders and animals, half as much again to a boss. An arrow out of hiding does half as much again. A quiet kill wakes nobody. None of this ever counts against players.
- The fight music waits until somebody has noticed you.
- The shade of painted dense forest on a hill lies on that hill like its ground, below everybody who walks there, and trees of two heights keep their order where they cover each other. No map has such forest yet.
- Whoever presses against the back of a hill is covered by it down to the last pixel.

### How people carry their things, and the villagers

- You carry your things in a new way. Tools, staffs, spears and bows are on your back, blades, short tools and wands at your belt, and both arms hang down. A thing comes to your hand when you use it or aim with it, and goes back four seconds after the last use. Lanterns, torches and buckets stay in your hand, close to you. You see the same on every other player.
- Bows are held in front, upright, by the middle. The string goes back to the cheek, the bow bends and the arrow lies on it, in eight directions, also on horseback and in a boat.
- Seeds, food, potions and other small things show in your closed hand, and furniture, chests and machines in both arms. Before, most of them were not seen, or floated over your head.
- Shield, quiver, cloak and a long thing on the back no longer fight for one place. While both hands work the shield is on your back.
- The fishing rod stays over the water as long as the line is out, and a lantern shines on while you sit.
- The villagers with a trade are drawn as finely as everybody else. They are the same people in the same clothes: Farmer Bob under his straw hat, Fisherman Fin under his dark one, also while he fishes. New are their working, eating, washing and sitting in the fine drawing (BUG-195).
- `npm run import:villagers -w @orchard/tools -- <art folder>` adds the drawings of these people to the wardrobe. `import:wardrobe` does the same at its end.
- Marlow, Bob, Fin, the quartermaster of the Delve and the orchard worker get through again: they reach the ferry, their work, their meals and their beds, and are no longer worn out for good.
- What a villager says about their day ("Back to work.") stands in a speech bubble over their head, for a few seconds. Before, it stood under the action hint, as if it were something to do.

### The sea, ships and instruments

- A new sea: light water over sand, dark water far out, calm bays, foam along beaches, quays and cliffs, and wave crests that run with the wind of the day. Warm, cold, swampy and volcanic coasts have water of their own. It shows once the pictures of the sea are published with the map.
- Lakes and rivers look new, in the manner of the sea: clear green shallows, darker deep water, thin lines along the current, and a soft change where a river runs into the sea. Each kind of land gives its water a colour of its own; ponds in swamps carry duckweed, and in the cold a rim of ice lies along the bank. Fishing, boats and where you can walk stay as they were.
- Reeds, water lilies, rocks, rowing boats and the fish trap stand in the water without the bright blue ring, and waterfalls and bridge arches have the colours of the new rivers.
- The painter of the sea (`--ground-pictures` with `--sea`) now paints fresh water too, under the same layer, switch and list. A map with painted sea has to be painted again before it is published; squares of open sea keep their pictures.
- Ships can sail by themselves: set the sails with W and S, steer with A and D, and the wind decides how fast. Large ships drop an anchor with R. New line "New ship steering (trial)" in the settings; off until you turn it on, and it counts from the next time you board.
- The helm of a ship stands over the hotbar, or over the purse where the hotbar and the frames fill the middle: the wind, the sails and the anchor, and a compass rose for captains who carry a Pocket Compass. On touch screens there is a tiller for the left thumb and buttons for the sails and the anchor.
- The Orchard Sloop has a new drawing that turns in sixteen directions, with sails that are set, reefed and furled. Its hull is as long as it looks, and it can be boarded from four tiles away.
- Ships leave a wake that bends with their course, push a white wave at the bow, and lie in the water with a shade and a mirror picture.
- New: the Spyglass. From a hill or a boat one looks through it at a round piece of land or sea 30 to 50 tiles away, turns it with the movement keys, the thumb pad or the pointer, and lowers it with E. Everything near is dark meanwhile, nobody can steer while looking (a ship under sail goes straight on), and others see it at one's eye. With a Field Map in the pack the land one sees is drawn on it. Iona sells the plan; it is made at the anvil by a jeweller.
- New: the Weather Glass. It hangs on a wall at home and tells everyone in the room tomorrow's sky, the hours of rain and where the wind will blow, on its own face and in a line under the place name. Ada sells its plan; it is made at the workbench from planks, glass tubes, a copper plate, a bronze bar and a glass pane.
- Rain falls on other days every year, as often as before. A running world changes over at the start of its next day.
- Indoors the round map shows the room: a wooden floor inside dark walls at home and in the village houses, stone in a cellar. It used to paint a meadow with the sea around it.
- Wall clocks, landscape paintings, pan racks, oven cloths and towel rails hang at eye level in your home, no longer on the skirting board.
- With furniture in hand, F says "Move closer to place it" when you point at a spot out of reach.
- On the large map the name of a land no longer lies under your own dot.

### Places

- Nine burnt woods stand on Cinderwake: tall black pines with embers in the bark that nobody can walk through. They line the coasts and the heights, and one of them hides a clearing. They show once the map is changed.
- The summit of Cinderwake carries the Founders' gate: a tall keep over a walled yard, with a bridge over the lava and fire pillars at its stairs. In the south-east lies a new shore of black ash with a stone arch over the sea, half-buried houses and a wreck.
- Cinderwake has a dock of its own land: a quay of basalt columns that ends in broken corners, charred timber with iron bands over the water, a stair into the sea, a crane, mooring stones and lamps. The ferry, the boats and every way stay where they were.
- The map editor has the whole harbour set under Things, Harbour: floor, edges, corners, kerbs, wall, stair, piles and everything that stands on a quay. Jetties are under Walls and join by themselves. A thing that lies on the ground is now put on the ground also when nobody has used it before.
- Cinderwake has painted cliffs and ground: dark basalt walls with fire in the cracks, ash, cooled lava, black sand, and rivers of lava with a crust. Lava falls move, and at night the fire shines by itself. It shows once its pictures are published with the map.
- With the graphics card painter switched on, a painted cliff goes to the graphics card once, not again for every piece in every frame.
- Cinderwake has a new path of old basalt slabs and trodden ash in place of the bright paving. The slabs lie near stairs, bridges and the dock and thin out in between.
- The map editor has three new path brushes: trodden ash, broken old road and old basalt slabs. They lie on any ground, and over lava they make a bridge.
- The Warden of the caldera guards the yard of the Founders' gate and can be fought there.
- A tall building can burn in several places at once, each fire with a flicker of its own. At night the crown and the towers of the keep on Cinderwake are alight, not only its door.
- The works of Willowharbour have their new look: a smithy with an open forge, the furnisher's workshop with its tall window, a coal shed, a tall brick chimney that smokes behind the steam engine and glows at night, a cobbled cart way, and a charcoal burner with a smoking mound and a pole hut at the edge of the wood. Every door, machine and rail stays where it was, and only the foot of a thing blocks the way.
- The work panel of Willowharbour stands below the round map and no longer covers the number of players (BUG-202).
- The low shores in the north of Willowharbour have a way out: a trodden trail climbs the end of the hill (map change `willow-shores`, published on its own).
- Ten built stairs on open hills can become natural ramps, one or two tiles wide, on the main island and Willowharbour, as two map changes of their own. Trodden trails lead over those of the main island. No hill changes its height and every way up stays where it is.
- The two oases of the main island get their shores of sand back, with dry grass around them for the palms, once the map is changed. Sand has clean edges to water, desert and grass.
- The open moor on the main island can get its landmark, as a map change of its own: a head of rock and grass, five steps high, with one winding way up that turns once. Everybody can walk to the top.
- The quarry hill on the main island can get its cut wall, as a map change of its own: one sheer face, four steps high and thirteen tiles long. The built stairs still lead up in the west, and three ramps with a trodden trail wind on to the top.
- The ferry and the freight board call their stop on the main island "Bell Lake", after the land it lies in. The guide at the dock of Willowharbour says the same, and that the Delve cave is in the Watchwood.
- The freight cart of Willowharbour reaches the quay again. A shed had grown nine pixels into its road and stopped it for good; the shed now stands one step further south. The rowing boat at the head of the freight quay lies beside the timber pier, out of the way of the ships.

### Houses, furniture and gardens

- Old house furniture: 59 pieces to build at the workbench, from chairs that turn four ways, a laid dining table and a curtained bed to portraits, carpets and windows. Candles and fires can be lit and put out; chests, wardrobes and bookcases hold things. Four books of plans at the furnisher's teach them. Amethyst dust gives a placed piece the pale colours, topaz dust the dark ones again.
- Windows seen from inside, in the mage tower and at home, turn dark at the same hours at which the windows of the houses outside are lit: from six in the evening to six in the morning.
- Old house rooms: windows seen from inside, by day and by night, in seven sizes and for a dark and a pale house front; low, single and double doors, shut and open; a gallery arch with its rail; stairs up and down, and a wide main stair. In the pale colours cloth is now a calm grey blue, bricks are warm, and the strip under a door is old brass. Nothing in the game uses them yet.
- Rooms can have the walls and floors of an old house: nine walls, six floors and three rugs, in dark and in pale colours (grey blue cloth, warm brick). Nothing in the game uses them yet.
- Old house furniture: 41 more pieces to build at the workbench. A fifth book of plans at the furnisher's teaches 38 of them, for the kitchen, the cellar, the bath, the school room and the attic, from a kitchen range and stacked casks to a chest of small drawers and speaking tubes. An upright piano and two large plants are in the book for rooms, also for those who have read it already.
- Pieces of the old house can only be made by those who have read the book of plans that teaches them.
- A garden gate with two lamp piers that opens and shuts, and low garden walls of pale and of dark stone. They join the walls round them, and the Garden Plans teach them.
- Sit down on a stone bench in the garden, two people side by side.
- Garden pieces to build for your farm: a stone garden wall and a tall dark old stone wall that join themselves, also on a
  slant, a hedge that joins itself, a stone bench in two directions, a stone urn, a red and a white rose arch to walk under, and
  a pavilion to walk into. One book of plans at the furnisher's teaches them all. Hedge cuttings come from felled spruces, or
  from the farmer and the storekeeper.
- Pressing E before the free half of a bench sits you down beside a friend; it no longer asks them for a trade.
- Three empty tables for the mage tower set, in all three styles: a long walnut table, a walnut desk and a round walnut table. Put lamps, books or a desk cloth of your own on them. The recipes are in The Tower Study plans. The skulls with candles now stand on a table too, and those you already placed stay where they are. The black desk cloth hangs over the edge of a table instead of standing on it.
- When a book of plans gets more recipes, everybody who has read it learns them for nothing the next time they enter the world. The three empty tables are the first.

### Stories that only you see

- A quest can show people and things that only you see. They stand in the shared world, talk to you like anybody else,
  and never block the way for others. A small glint shows a thing you can use when you are near, and the line beside it
  says "Only you see this". No quest uses it yet.
- Authors: a stage can list who and what it shows, for the stage, until the quest is over, or for good. The whole list
  is sealed like the letters of a quest, so nobody can read ahead who appears where.
- A scene that only you see begins when its pictures are there, and fetches the next ones in time, so nobody speaks before you can see them.
- A question with little time shows a line that gets shorter. To let it run out is an answer of its own: nobody chooses for you, and closing the window by accident is not silence.
- With "answers without a time limit" there is no line, and "Say nothing" is one of the answers.
- Behind the scenes: the game can now play small scenes that only one player sees, with people who walk and talk, a light that sinks and comes back, a door of light and a question. No quest uses it yet. People who test the game can type `/testscene`.
- A scene waits for you. Walk away, lose your connection or load the page anew, and it goes on from its last safe point once you see the game again. An answer you have given stays given.
- New setting under Accessibility: answers without a time limit.
- After a story the world can stay different for you alone: somebody has left, somebody else keeps their shop, a lamp stays dark. Other players still see it as it was.
- Whoever stands in for somebody sells the same goods and helps with the same quests, under their own name. Nobody loses a shop because of a story.

### Studio, authors and the painted ground

- Studio's map editor shows the painted forests of the live map, with the same trees as in the game. They are loaded as one looks round, go when the forest is taken off the map, and come back with undo. They belong to the layer "Canopy / Foreground".
- The map editor decides square by square what is shown painted: an island that players see painted is painted, and one they see as tiles stays tiles. A change is painted when it touches painted ground. Publishing a map goes by the same rule, so one hill no longer makes a painted patch on an island of tiles.
- The program that paints the dense forest now says which trees stand where it grows, takes the wild ones off the map with it, and names everything else that needs a decision.
- Publishing a map from developer mode keeps its painted forests. A change that would need new trees painted is refused, and the message says so.
- The check of the ground takes a painted forest for a wall one can see.
- For authors: a small container can have parts (`holds.parts` on the item), each with its places, its goods and its own heading in the window. A part with `resting` only changes while the player rests: ten seconds after a fight, and no spell on the way (`balance:rest_after_fight_seconds`). No item uses it yet; it is made for the grimoire.
- Houses that are painted tile by tile are drawn on maps, with their windows lit by the clock. They block their whole tiles
  and nothing above them, and open round whoever stands behind them.
- New building set for houses, the rule and the pictures: paint any patch of tiles and walls, corners, hips, valleys,
  ridges, gables, wings and towers find each other. One to four storeys, low, normal or steep roofs, a pale house and an
  old dark one, with windows, doors, dormers, chimneys, balcony, steps, climbers and lamps. Studio learns to paint them next.
- The map editor can work out the painting of a whole land (snow, swamp, desert and so on): ground, rivers, cliffs, streets and woods under the stroke keep their shape and take the look of the new land, each part can also be painted alone, and the width in which two lands run into each other is written on both sides of their border. Nothing on the map changes yet; the brush itself follows.
- Trees that stand in a newly painted land become trees of that land (spruces in the snow, palms and acacias in the desert, ashwood on ash) and are what they were when the paint is taken back. The world now accepts such a change with a map: the tree keeps its place and its harvest state. Trees that a player planted always stay. Nothing on the map changes yet; the brush itself follows.
- A land that is painted on the map (snow, swamp, jungle, mushrooms, desert) now shows in the ground, the rivers, the paths and the cliffs of its island, and thins out into the land beside it. Nothing changes on an island where no land is painted.
- One stroke of a land never changes a whole island by itself: a publication refuses an island with a new look until somebody has said yes to exactly that island and its pictures are painted. Taking the stroke back brings the old pictures back.
- A lake or a river is one water: where only a part of it lies in a painted land, its water keeps moving all over and only its banks change.
- The cliffs of a high desert are sandstone instead of brown rock with a green rim.
- For authors: publishing a map measures how far its things really reach, instead of counting each at double size. High ground with tall buildings no longer fails that check for no reason, and a picture that really is too tall is refused.
- Texts of the game can now point at a name instead of spelling it: `{name:npc:marlow}`, or `{first:npc:farmer_bob}` for what people call somebody. The name is filled in when the text is shown, in talks, quests, letters and item names. The check of the content refuses a name that points at nothing. No text reads differently yet.
- The supper board, the work board, the guide, the delve and the hints call people by the name they have in the content. Before, the program spelled a dozen names itself, so somebody with a new name kept the old one there.
- The game can draw painted dense forest: people walk before and behind its trees, crowns over the player open like those of any other tree, and it takes the light of the hour and of lamps. No map has such forest yet, so nothing looks different.
- Dense forest on the map gets its finished pictures together with the ground and the cliffs, and the ground is closed exactly where its trunks stand. No map has such a forest yet.
- The shared terrain painter can paint dense forest of 16 kinds from map tiles: whole trees, one closed roof for each kind, and the exact ground that blocks. No map uses it yet.
- The map editor of Studio shows the map as the game does: painted ground, cliffs, banks and sea. Where somebody digs, raises or floods, the plain tiles show at once and the painted picture follows a moment later. Undo brings the old picture back straight away.
- The map changes of a release go out as one change with one way back, made and checked by one command.
- The check for missing pictures of the sea no longer names squares that have no water to show, so Studio can publish painted land there.
- Studio: a view on the map that shows where people can walk, what blocks them and what only covers them, and a page for a single thing where its footprint and depth line are set by hand.
- Studio: a new ground for the map brush, Sooty earth, for the places before a forge or a kiln. It joins the packed earth of a yard, the paving and the grass by itself.
- The game no longer stumbles over a browser that blocks its update worker.
- The coast and other hilly places run much more smoothly: cliffs and high ground keep their light from picture to picture and get a new one only when the light on them changes.
- Studio's map editor shows the same art as the game: things, houses, trees and ground are drawn from the redrawn pictures at every zoom, near and far, and so are the rooms and people on the people page.
- A picture that is slow to arrive is asked for again with more time, in the game and in Studio. When it comes after all, it takes the place of the pink question mark by itself; before, the question mark stayed until the page was loaded again.
- The map editor also shows the small plants that the island grows by itself, such as flowers, mushrooms and lilies. Water, paths and cliffs that are painted over them take them away in the same step, and undo brings them back. Before, they stood in the new river.
- The map editor paints ground, cliffs and sea only where players see them painted, so a place looks the same in both. A land that somebody paints is always shown painted.
- The ground of the jungle is calmer: fewer patches of red earth.
- The world no longer stands still for a moment once after every update, when the first player has signed in.
- At night, painted stairs take the light of torches and fires like the walls beside them. They used to stay dark.
- Painted dense forest is drawn from few finished pieces, and lamps shine smoothly on its trees. On a computer without a graphics card that makes it about four times as fast.
- The painter of dense forest is a part of its own now. Whatever only paints ground and cliffs does not load it.
- New building pieces for Studio, not placed anywhere yet: a pale country house with wings and lit windows in the evening, and a tall garden wall that joins itself: corners, ends, branches, ivy, piers with and without a lamp, and an iron gate, open and shut, for walls that run either way. Beside them a pavilion one can stand in, two fountains, clipped yews, urns, benches, rose bushes and a rose arch.
- A tall wall opens round whoever walks behind it, like a house, and the lamps on its piers burn at night.
- A full wall set for Studio in two stones: pale garden stone, 3 steps and 1 step high, and old dark stone, 6 steps and 2 steps high. One step is one cliff step. Paint any outline: straight, at a slant, corners, branches, crosses and ends join by themselves, and buttresses, ivy and piers with and without a lamp go anywhere in the line.
- For the old stone also a big iron gate, shut, open, or with only its small door open, side gates, gate piers and a gatehouse. Nothing of it is placed anywhere yet.

## Root 0.106.0 / Game 0.78.0 / World 0.53.0 / Sim 0.56.0 / Engine 0.47.0 / Assets 0.45.0 / UI 0.70.0 / Studio 0.32.0 — Clocks that tell the time, names for the land, new music in every place

- The land has names in the game, as soon as a map with names is live: the ribbon at the top says where you are, a name shows softly over the world when you walk into another region, and your Field Map carries the names of the land you have seen.
- The map can carry names for its land: islands, regions and places. The names come to the world and to the game with the published map. A first painting of all three islands lies ready as a map change of its own.
- The Wall Clock and the Grandfather Clock are useful now: they tell time, date and season to everyone in their room, guests too, in the same line as a worn Watch. Their hands show the time of day. The clocks in Willowharbour's inn, at the carpenter's and at the furnisher's do the same.
- Drawings for three horse carts: a farm cart, a pedlar's cart with a lantern and a dray, with five kinds of load, and the horse in two slanted views. You cannot get one yet.
- Cellar Studio's map editor has a Regions tool: a list of islands, regions and places with colour and size, new names, renaming, merging and deleting, and painting with a brush, a line, a box or a fill that stops at water, a cliff or another region. Names lie on the map while you work, every step can be undone, and Compare shows both sides.
- New piano and string pieces for dusk, night, rain, houses, the inn, cellars, the Delve lobby and the desert replace the last synth music. Short, quiet variations also reach home and the open land. The long pauses stay the same.
- The interface size can be set on the sign-in screen and in the camp too, in half steps, with several sizes on every screen.
- The sign-in card has no thin lines through its buttons any more at odd zooms.
- After an update the start screen no longer mixes old and new pictures, songs and sounds.
- Under the floor, not to be seen yet: how a ship sails, and the sloop drawn in sixteen headings.

## Root 0.105.0 / Game 0.77.0 / World 0.52.0 / Sim 0.55.0 / Engine 0.46.0 / Assets 0.44.0 / UI 0.69.0 / Studio 0.31.0 — New cliffs, painted ground, one rowing boat

- The whole island gets new cliffs and painted ground, once its pictures are published: rock walls with their own face on every side, waterfalls that move, and grass, sand and water that run into each other without tile edges. The streets of Willowharbour follow later.
- There is one rowing boat now. Yours, the ones moored at the quay, the one on the slip and the upturned one are the same boat at the same size. You sit inside it and row with calm strokes, and the oars lie in the boat when you leave it.
- The two basins of Willowharbour's harbour open to the sea, once their map change is published: the pier no longer runs down to the stone pier, and the rocks and fish traps leave the fairway. Every moored boat gets out, and you can row in and tie up.
- The village's handcart, hay cart, flower barrow, bird bath and bean rows are drawn anew, and so are the things on the quay: rowing boats, nets, lobster pots, anchor, net winch, lifebuoy, signs and crates.
- Bob's farmhouse has light in its windows from six in the evening to six in the morning, and on your own farm the lantern of your barn burns at those hours.
- The village's stalls, benches, tables, flower tubs, notice board, woodpile and lamps are drawn anew. Every stall shows what it sells.
- Hedges, stone walls, the fences and gates of the village and the rose arch are drawn anew. Walls carry pillars only where they end, turn or meet; every join closes without a gap.
- You can place furniture and hang things on the wall while you stand right at the wall. Before, the game said "Keep an escape route open" for no reason.
- Fin's hut, his small dock and the mossy rocks of the camps are drawn anew.
- Bob's farm is drawn anew: farmhouse, red barn, well, hay, scarecrow, trough, Jane's stone, flower pots, the wooden and white fences and the gate. The fences you build look the same way and meet without gaps.
- The workbench tells how many recipes you know, also while you search the recipe book. Before, it counted only what the search found.
- Marlow's and Fin's camps are drawn anew: both tents, the camp fire in its ring of stones with a flame that climbs and throws sparks, the cooking fire with a pot under a tripod, log bench, stump seat, stool, folding chair and fishing rod. The barrels everywhere look the same way.
- Small fixes of the mage tower set: cobwebs end at the wall, the raven is called Raven on a Perch, and the raven, the chains and the roots are easy to see on the dark slots of the belt.
- Houses, barns, boulders and boards block the ground they really stand on. You no longer walk into the back of the greenhouse, and no invisible wall stands behind the village barn. You can walk under the village bell.
- 37 drawings for two new places on Cinderwake, a gate on the summit and a shore of ash: a keep, a stone arch over the sea, a wreck, half-buried houses, fire pillars and more. They are not on the map yet.

## Root 0.104.0 / Game 0.76.0 / World 0.51.0 / Sim 0.54.0 / Engine 0.45.0 / Assets 0.43.0 / UI 0.68.0 / Studio 0.30.0 — Marlow's camp, Willowharbour's green and harbour, lamps that keep the hours

- Marlow's camp gets a place of its own, once its map change is published: a clearing under rocks and an old oak with lanterns, a brook with two small falls and a pond, the wagon, a stone door in the rock and earth paths that lead there.
- Willowharbour's green and harbour are drawn and laid out anew, once their map changes are published: the inn, the Archive, a fountain, the bell, stalls, a lighthouse, the fisher house, the net shed and the quay. The street lamps there follow the clock and are no longer switched by hand.
- More furniture for your own house: 22 dark pieces, such as a bone orrery, standing coffins, a grave altar, soul jars and a skull brazier. Willowharbour's furnisher sells two new books of plans that teach them, **Bones and Black Candles** and **The Silent Hall**. Gem dust changes their light like that of the tower's furniture.
- The drying scrolls, the writing desk, the lectern and the floating books of the mage tower no longer flicker orange. They shine in the colour of their style.
- The lamps of Willowharbour's quay, yards and gardens and its lighthouse light up from six in the evening to six in the morning, by the clock on your screen. Before, their pictures stayed dark.
- Ready for new animals and people: every movement of a drawing can have its own speed, an animal can show its own pictures when it is hit, and people with a trade can be seen working at their place during their working hours. People drawn with a picture of themselves asleep lie in their bed at night, their head on the pillow. Everybody who is in the game today moves as before.
- Ore on the island comes back only where you can reach it. Ore that stands in closed ground moves to another of its places.
- Ready for new quests: tasks to defeat somebody, to cast a spell, to hand things over in parts and to do something at one certain place.
- Studio: the map check warns when a hill hides stairs, a door, a chest, a sign or a rock. The quest pages say which parts of a quest everybody can read. Before a release, the copies of secret quest texts are checked.

## Root 0.103.0 / Game 0.75.0 / World 0.50.0 / Sim 0.53.0 / Engine 0.44.0 / Assets 0.42.0 / UI 0.68.0 / Studio 0.29.0 — Real farms on the island, new trees, ingredients for spells

- New to build at the workbench: the **Sawbench**. It saws wood into beams and stone into cut stone, which the stations for spell ingredients are built from.
- The furnace draws a glass pane into two glass tubes.
- Three herbs for spells. Farmers sell their seeds, and each has its own way to grow:
  - **Fireleaf** grows on any field.
  - **Moonwort** grows only at night, from nine in the evening to five in the morning.
  - **Graveroot** grows only without light. You can now till, water and plant the floor of your cellar for it.
- All three also grow wild: Fireleaf in the calm places of Cinderwake, Moonwort in the southern forest and Graveroot in the south-western desert. The last two open only at night. A picked herb is back after a day.
- New to build at the workbench: the **Crystal Bed**. In your cellar it grows a crystal shard every minute and a half, up to twenty.
- Two more stations from the workbench turn herbs and crystal into ingredients for spells. The **Ore Mortar** grinds 25 raw goods into 5 refined ones. The **Cauldron** boils them into fine and perfect ones, together with Essence, glass and cut gems.
- **Quartz** hides in the walls of your cellar, far from the ladder. The mortar breaks one piece into 8 crystal shards.
- Stronger spells now use an ingredient as well as Mana, such as Charged Dust for Frost Shard or Storm Glass for Chain Lightning. One is opened when the spell goes off and lasts for up to 20 casts. A spell that is broken off uses nothing. The spell slot shows how many casts you have left, and turns grey when you have none.
- Firebolt, Summon Rain, Wisp Light, Kindle, Mend, Quicken Growth and Spark still need only Mana. Travel magic keeps its price. You keep every spell you know, and in a delve no spell uses an ingredient.
- Arrows and spells stop at the foot of a wall or a tree trunk, at the same place where your own feet stop, for you and for your enemies. Crowns, roofs and everything high above the ground let them pass, and so do low things: fences, chests, stumps. The line of a drawn bow ends where the arrow will.
- Fruit hangs on the trees piece by piece. You pick one at a time and it is gone from the tree, for everybody. A grown tree carries up to six fruit and two ripen each day, one after the other. The hint at the tree says how many hang there.
- Fell a fruit tree, or shake it with **Thunderclap**, and the fruit that hangs on it drops to the ground around the trunk. **Grafting** gives one more for every second fruit.
- Quests can now branch: they have stages, choices, talk that belongs to a stage, and more than one ending. The ten quests of today play as before and your progress is kept.
- **Your farm on the island is your farm.** Where a tent stood for every homestead there is now a small picture of the real one: your buildings, fields, trees, fences and machines, each in its place, on the grass, sand or snow it was founded on. It is drawn again when the last person leaves the farm, every five minutes while somebody is there, and each new day. It shows no people or animals and says nothing about what your chests hold. A farm with nothing built on it keeps its tent.
- On hills your feet stop at the foot of the wall at every step, not only at the lowest.
- On top of a hill you can walk to the real edge. A ring one tile wide was closed there. The island opens it with its next map.
- Behind a tree, a house or a hill you still see yourself: a small see-through circle opens around you.
- Every tree is drawn anew: oak, birch, spruce, apple, cherry, peach, pear, palm, acacia, ashwood and cactus. Each has its own look when small, medium and big, and a stump for each size. Big trees come in more than one shape, and the cactus is greener. The trunk blocks as before, however large the crown is.
- Furniture of the mage tower for your own house: 50 pieces, each with a recipe at the workbench. Willowharbour's furnisher sells six books of plans that teach them. Hold gem dust, face a piece and press F to change its light: topaz for the tower's own colours, emerald for grave light, sapphire for frost light.
- Cinderwake: cliffs, coasts and lava rivers join without gaps.
- The world refuses to take away the definition of anything a player still carries, stores or has built, and of a quest somebody is in the middle of. It says what is in use and how many.
- Studio: a quest board where quests are drawn as cards and lines and can be played through before they go live, and a page for people: how they look, where they stand, when they work and sleep, and how they walk there.
- Under the floor, not to be seen yet: round rooms and the first furnished rooms of the mage tower, painted cliffs, a store for painted ground, forest that blocks along its trunks, and mountains of up to sixteen levels.

## Root 0.102.2 / Game 0.74.2 / UI 0.67.2 — The redrawn world for everyone

- **World scale** in the video settings now starts at 2x. At 1x the redrawn world art was hidden and the old coarse tiles showed. Who picked 1x keeps it.

## Root 0.102.1 / Game 0.74.1 / UI 0.67.1 — After the fifteen spells

- A second click on **Put away** or **Quench** at the anvil no longer reaches **Make all**, which stood under the pointer the moment the list came back and used up all the metal in the bag.
- The light of a short spell, such as Daybreak or Thunderclap, now shows also when the game is slow for a moment.
- Studio: the side panel of the operator pages scrolls to its last button again, and stays where you scrolled it. "Set level" and the other player actions can be committed in a window of any height, and their preview lists only what changes.

## Root 0.102.0 / Game 0.74.0 / World 0.49.0 / Sim 0.52.0 / Engine 0.43.0 / Assets 0.41.0 / UI 0.67.0 / Studio 0.28.0 — Fifteen spells, doors of light and hot work

- Twelve more spells for those who go further along the roads. Nine of them are in the skill window:
  - **Flame Burst** (Fire, level 18) opens a ring of fire where you aim and burns up to four enemies.
  - **Ember Storm** (Fire, level 28) lets burning stones fall. Each shows its shadow before it lands, and an enemy that has moved on is not hit.
  - **Thunderclap** (Storm, level 18) throws back everyone close to you, fells those who are wet and shakes ripe fruit from the trees.
  - **Chain Lightning** (Storm, level 22) runs through four enemies, farther if they are wet.
  - **Charge** (Storm, level 14) sends lightning into a storm jar.
  - **Root Snare** (Rain, level 12) holds up to three enemies where they stand.
  - **Ice Path** (Rain, level 16) freezes up to five tiles of a river or a lake in front of you. For 20 seconds you and others can walk across. It cracks before it goes, and if it melts under you, you swim to the nearest bank. It does not hold animals, carts or enemies, and the sea does not freeze.
  - **Harvest Moon** (Rain, level 30) shines once a season, between nine in the evening and five in the morning. Every crop of yours within five tiles gives one more if you harvest it within a season.
  - **Ward** (Light, level 8) takes the next blows for you or a friend, until it breaks.
- Three spells are only in books, found on the island. The Standing Flame teaches **Flame Wall** (Magic level 24) and Of Black Clouds teaches **Thunderhead** (level 26). Both lie in the hardest camps of Cinderwake. The First Light teaches **Daybreak** (level 20), which harms the undead all round you. It waits at the entrance for everyone who beats the Cellar Delve and does not know it yet.
- A book says which level it asks for. Below that level you keep it, or trade it.
- New for the workshop: the Storm Jar. Build it from glass, a copper plate and an iron bar. Full, it turns a mill, a press or a sawmill beside it for 60 seconds, without water or coal, and it uses its storm only while the machine works. Charge fills one jar, a Thunderhead two of those under it.
- **Mark** and **Recall**, one new skill at Magic level 12. Mark puts the place you stand on into a memory stone. Recall takes you back there after six seconds of standing still. Recall costs 60 Mana, 1 Essence and one journey of the stone.
- Make a memory stone at a workbench from stone and 2 Essence. It holds one place and ten journeys, shows the land it leads to, and works only for whoever marked it. An awake lodestone fills it for 5 Essence or wipes it, so that you can give it away.
- **Portal**, a new skill at Magic level 30, tears a door of light to any lodestone you have woken. It stands for 30 seconds and shows the other side. You and seven others can step through with the action key, also friends who have not woken that stone. It costs 80 Mana and 8 Essence, needs three awake lodestones and rests for 15 minutes. It dims and beats before it shuts.
- Hot work: with a Forge Hearth within four steps of an anvil you can forge a weapon, tool or piece of armour hot. Pump the bellows until the metal is bright, then choose the blows the piece needs. Bright metal takes each blow twice, red metal once, and dark metal goes back to the fire. You choose, there is nothing to time, and nothing can be spoiled.
- Finish a piece in two heats or fewer and it gives half as much experience again. Making it cold with one press stays possible.
- New to build at the workbench: Bellows, the Forge Hearth and the Quench Trough. The trough cools a finished piece at once; without one it cools by itself in a few seconds.
- A click on a machine casts the spell you have ready, and no longer opens the machine.
- Animals, villagers and enemies walk on stairs at their usual pace, as you do.
- When the island is rebuilt, the world first checks that nothing of yours ends up under water, in a wall or out of reach: chests, crops, beds, doors and the places in your memory stones. A map that would do that is refused.
- Studio can set the level of a character in any of the five skills. The points follow from the level. A level too low for the points already spent is refused.

## Root 0.101.0 / Game 0.73.0 / World 0.48.1 / Sim 0.51.0 / Engine 0.42.0 / Assets 0.40.0 / UI 0.66.0 / Studio 0.27.0 — The main island, mended

- Rivers on the main island run as one stream, and a new spring hill sends a real waterfall over its cliff.
- Coasts have bays, headlands, beaches of different widths, and rocks on shore and off it. Sand, dry grass and grass meet with clean edges.
- Every stair stands in a straight piece of cliff. The desert in the west that looked open but stopped you can be walked.
- A cog on the sign-in and character screens opens interface size, music, effects and reduced flashes. The interface size slider in Settings, Video now works. The camp and the game each keep their own size.
- Water that falls over a cliff is as wide as the river above it.
- Studio checks a map for broken stairs, pinched rivers, bare joins and ground that is closed without a sign. A trial of the new map editor, which paints terrain and shapes the cliffs and banks around the brush, is in the code but switched off.

## Root 0.100.0 / Game 0.72.0 / World 0.48.0 / Sim 0.50.0 / Engine 0.41.0 / Assets 0.39.0 / UI 0.65.0 / Studio 0.26.0 — Music, sound and steady stairs

- The camp piano carries into the world. Short, quiet phrases leave room for the wind, village bells and the sounds of work.
- Nearby danger draws in strings, piano and flute. Each Delve guardian has its own final movement for electric guitars and drums. A lost fight ends with one of three laments.
- Ground, tools, weapons, spells, creatures, machines, travel and menus now draw from a shared collection of recorded sounds. Distance and walls soften them.
- Adjust music, effects, ambience and interface volume separately in Audio settings. The credits are there too. Studio can audition the recordings alongside the songs.
- Walking on stairs feels like walking on level ground. You climb with your feet, at your usual pace, and no longer vanish behind the steps or shoot up at the edge.
- Cliff walls run right up to the stairs. Dry grass has an olive edge on beaches and around an oasis instead of a green stripe or bare squares.
- On an ultrawide window the camp shows all of its scene. Whoever stands in front no longer fills the height of the window.

## Root 0.99.0 / Game 0.71.0 / World 0.47.0 / Sim 0.49.0 — New Willowharbour, the Delve and a book of spells

- Seen from the side, a carried bow is in the front hand and points the way you look. It pointed behind you.
- Crafting by hand shows a work cloth and only counts what your hands can make. The workbench appears when you stand at one.
- The strip with the account name and the keyboard hints under the camp is gone.
- Names and speech bubbles move smoothly with the person they belong to. They used to hop beside you as you walked.
- Ground you remember outside your sight fades evenly into the dark. The loose tan, grey and teal squares there are gone.
- Coal lasts about thirty times longer in a boiler: 200 seconds a piece. One jug of must by steam costs three coal, or two when a gearbox turns the press at double speed. A waterwheel still costs nothing to run.
- Every screen of the Cellar Delve is new, painted in twice the detail: the entrance, choosing a boon, the Trader, the way through the rooms and both endings. They fit a computer, a phone and a phone on its side.
- Boons are cards that turn over one by one. A card says what it does in one sentence, what you have now and what you will have, and which of your boons it goes well with. Press 1, 2 or 3, or tap a card and tap it again to take it. With reduced motion the cards simply lie there.
- Doors shine through the wall and carry a sign that says what waits behind them. A row of twelve beads shows how deep you are, and a guardian has a bar with its name, its Health and how often it still gets up.
- The Trader can be paid from the first meeting: prices start at 8 embers. Buy as much as you can pay for, or leave for free.
- When a run ends, you see how far you came: rooms won, enemies beaten, time, embers, boons and what stopped you. The entrance remembers your deepest room and your wins.
- After the third guardian you go straight up into the morning, without a last boon you could no longer use.
- Each win after the first adds a small gold stud to the Delver Memorial Planter in your home.
- Lucky Strike adds whole points: 5 more in every 100 hits are critical, or more when it is rarer. Field Dressing says what it does: it gives back a share of your full Health.
- Inside, the ribbon reads Cavern, Caldera or Crypt, and the map shows stone instead of grass and sea.
- Five lodestones stand on the island: the Middle Stone near the start, the Half-Buried Stone in the sand, the Moss Stone among the ferns, the Stone Above the Falls and the Ash Stone. Hold your hand on one for three seconds to wake it. Each player wakes their own.
- Travel from an awake lodestone to any other you have woken, also without any magic. It costs Essence: 1 within a land, 2 to the next and 3 to the furthest. Stand still for three seconds; you pay only when you leave.
- Magic does not carry cargo. You take your gear and at most two stacks of heavy goods such as ore, wood or stone, and no barrels, chests, carts or animals. You cannot travel in a fight or out of a delve, and the game says why.
- Undead sometimes drop Arcane Essence, and the creatures of Cinderwake drop Ember Essence.
- Hearth Recall, a new skill at Magic level 6, takes you home: stand still for eight seconds beside a warm light and you are at your own hearth. It costs 25 Mana, works from every land and rests for 20 minutes.
- Blink, a new skill at Magic level 14, moves you up to three tiles at once, four at rank 2, over a brook or a fallen tree. It never goes through walls, gates or cliffs. It costs 15 Mana.
- Magic works everywhere: in houses, cellars, caves, the Cellar Delve and on farms. Summon Rain still needs open sky. In the Delve a spell costs only Mana: the staff or wand does not wear, scrolls stay unread and nothing is learned, because your bags are locked there.
- No spell harms anyone or anything in Willowharbour. Light works there as before.
- Settings, Access: "Reduced flashes" makes spells and hits glow instead of flash. It works beside your device's own setting for reduced motion.
- Five new spells. Learn them in the skill window; they take a free hotbar slot.
  - **Kindle** (Fire, level 4) lights a fire from afar and feeds it. The same fire takes more fuel only after a while.
  - **Spark** (Storm, level 8) strikes an enemy and jumps to the next one.
  - **Quicken Growth** (Rain, level 5) makes watered crops grow by a part of their time, each crop once a day.
  - **Frost Shard** (Rain, level 8) hits an enemy and slows it.
  - **Mend** (Light, level 4) gives you or a friend Health over six seconds.
- Rain makes enemies wet: they stop burning, cold slows them more and a spark jumps farther to them. It also puts out open fires.
- The Magic tree is now two landscapes: Fire, Storm and Rain in one, Light and Ways in the other. Three new passive skills: Focused Mind, Green Hands and Deep Well. The Tempo and Recovery skills cost one point instead of two; if you have them, the other point comes back.
- Casters have poses of their own: they thrust the staff at an enemy and raise it to call something, and they look where they aim.
- Firelight from spells is orange on grass, not green. The hotbar counts a trained spell's lower Mana price.
- Making things now teaches the Journeyman. Every weapon, tool, piece of armour, clothing, bow, jewel and part made by hand gives experience, and the first one of each kind counts five times.
- The anvil has its own window. Use it to see everything you can forge there, what each piece needs, how much you carry and the experience you get. Make one piece or as many as your goods allow, straight from your bag. Repairing with a damaged tool in hand works as before.
- The workbench shows the experience for what you are about to make.
- New station: the Crucible. Three copper bars and one tin bar become four bronze bars in a minute, over coal or wood. Build it at the workbench from bricks and copper plates.
- Smithing has parts now: copper and iron plates, copper pipe, iron rods and bolts. The bronze and iron weapons, tools and armour are made from them at the anvil. Pieces you already own stay as they are.
- New to make: Bronze Pickaxe and Candle. The Watering Can, Hammer and Lantern have a recipe as well.
- The anvil shows how many you have of each thing next to what a piece needs, and its lists fade at the edge instead of cutting a row in half.
- Standing right against an anvil, chest or machine no longer puts it out of reach.
- A bronze bar sells for 125 instead of 200, because it takes so much less copper and tin now.
- Trees give bark along with their wood. Pigs give hide too, sheep often do, and farm animals and birds leave more bones.
- Visitors see a workshop as its owner does: machines, belts with their goods, shafts and rails. They can open a machine's window, load it from their own bag and turn a crank; what they put in stays there, and their strokes earn them Industry experience.
- Only the people of a homestead do more: a worker takes goods out, starts, stops and picks what a machine makes, and a builder also builds and removes.
- Workshop machines block the way for everybody. Belts, shafts and rails stay free to step over. No machine can be built onto somebody or across their last way out.
- Every workshop machine has its own window now: crushers, water wheels, hand mills, belts, shafts, bins, hoppers, loaders and freight cars too. Press a stack in a bin or a freight car to take it, or one in your backpack to put it in. Taking a machine down, double speed and staff are behind the button with the wrench.
- E opens the machine or the freight car next to you, as it does with a chest or a furnace, and always the nearest one. You no longer need the Workshop menu for that.
- Escape closes one workshop or railway panel after the other; only then does it open the game menu.
- A crank turns no faster than a hand can.
- A water wheel turns in any water, also in the shallows you can wade through. Put it on the bank of your homestead with the water behind it.
- The Workshop and Railway buttons are round like the others and stand in the same row, on phones too. Their menus have the same frame as the machine windows, and you can walk on while one is open.
- Chests, fences, stations and other solid things can no longer be put down where they would close somebody in.
- Willowharbour is rebuilt. Paved streets run from the square to the quay, the workshops, the farm and the river, and every quarter has its own look. Every building kept its place and its door.
- Three new houses stand by the river: Fin lives in the hut, Bob in the cottage and Otto in the farmhouse. All three doors are open.
- Street lamps light the square, the quay, the river lanes, the workshops and the inn garden at night. The woods and the water between them stay dark.
- Signing in stays at the camp. Your e-mail and password, a new account, the letter, a forgotten password and signing out all happen in one card beside the fire, on phones too. No other page opens in between.
- Tick "Stay signed in" and the game remembers you for 30 days on that device. Signing out ends it at once, in every open tab.
- When a session ends while you play, you sign in again at the fire with your e-mail already filled in.
- The button in the letter for a new account no longer ends in an error.
- "Update ready" no longer appears on your very first visit.

## Root 0.98.0 / Game 0.70.0 / World 0.46.0 / Sim 0.48.0 — New clothes, sharper world and real fuel

- Players are drawn from the new wardrobe, in layers. Any hat, armour, shield or tool goes with any other, from every side, also while they work, ride, sit, sleep or sail.
- The world's nature, creatures, machines, buildings and ground are redrawn in twice the detail. Choose World scale 2x or Native to see it; 1x stays the default for now.
- Furnaces, campfires and cooking fires burn real fuel. A plank lasts 2½ minutes, a log 5 and a piece of coal 10, and the window shows how long the fire still burns. Anything cooking when the fire goes out waits for more fuel.
- All 26 skills that did nothing before now work, such as Multishot, Blade Dancer, Deep Pockets, Night Eyes and Beekeeping. Finding a new part of the island gives Journeyman experience.
- Honeycomb comes from wild hives, ten at most from a full one, and from a beehive you can build.
- Workshops make up for the time nobody was there, for up to 24 hours, as long as fuel, goods and room last. The powered press takes every fruit the Fruit Press takes.
- Firebolt, Summon Rain and Wisp Light are redrawn and light up the ground, walls and people around them. A cancelled spell fizzles out, and scorched or wet ground fades afterwards.
- Learned spells go on the hotbar like items. Press a slot to aim or cast; a staff or wand only has to be in your bags. The slot shows cooldown, too little Mana and a missing staff. The separate spell bar is gone.
- Trees, houses, furniture, fences and machines block you where they stand on the ground, and people walk behind them correctly. 225 objects and views were corrected.
- A night camp is the new front door: sign in, choose, create, rename or delete a character, change its looks and enter the world. An account can have six characters that share one farm.
- Choose skin, hair style and colour, eyes and beard. There is a slot for a cloak.
- Industry is a new skill track. It grows with goods your machines make, plus a bonus for the first machine of each kind. Thirteen of its skills work now, such as Belt Layer, Bellows and Master Engineer.
- Journeyman gets a Sailing branch with five skills, and experience for new coasts and delivered cargo.
- Every kind of window has its own frame. Furnaces, fires, presses, casks and workshop machines have their own windows that show what goes in, what comes out, fuel, power and time left. Load them by hand from your bag.
- The chat box is new, and buttons are smaller and warmer in colour.
- 120 new things to make and wear: 56 pieces of clothing and armour, 61 weapons, tools, staffs, wands and lights, and three quivers. Each has a recipe from materials you can get today, and an item level in its tooltip.
- The skill window is new. Skills lie along roads through a landscape for each track. Plan points, see what each rank gives now and next, and undo before you learn. Put a learned spell on the hotbar from here.
- The Cellar Delve no longer freezes at the first reward, and every sanctuary and shop room has a way out. Its boon buttons are smaller, and its status plate no longer covers the map.
- On a phone, chat opens again after its lines have faded.
- The interface is written in normal case instead of capitals.
- The game's letters now include the middle dot and accented names.
- Workshop Eye also tells how long a furnace, fire, press or barrel near you still needs, without pointing at it.
- The sign-in and loading pages show the release number, such as 0.98.0, instead of the game package's own number.

## Root 0.97.0 / Game 0.69.0 / World 0.45.0 / Sim 0.47.0 — Natural caves and new letters

- Windows, buttons, frames and bars are redrawn in twice the detail.
- The whole interface uses the game's own letters, called Hearth. Small screens get larger letters.
- Chat history is readable again, and the shop's search field sits inside its frame.
- Caves are generated in three sizes, with chambers and passages instead of straight tunnels. (These notes first said that players can wade their streams. No cave in the world has a stream yet.)
- Dig sand on beaches and in deserts, and clay at the edge of rivers and ponds, with a shovel.
- Hide, feathers, bone, fat, coal and tin each have a source in the world.
- One account can hold up to six characters that share one farm. This is the server's part; the screen for choosing a character comes in a later version.
- Browsers keep downloaded files whose name holds a hash of their contents, so a second visit downloads much less.
- All item icons are redrawn in more detail. They have been live since 0.96.0, which did not mention them.

## Root 0.96.0 / Game 0.68.0 / World 0.44.0 / Sim 0.46.0 — Lived-in houses

- Every Willowharbour interior is redesigned: smaller rooms, laid out for the people who live and work there.
- Place 69 new pieces of furniture at home, including potted plants, kitchen counters, tableware, rugs, armchairs, clocks and a piano. Each has a plan, a recipe and a shop. Plants, hay, barrels and tableware are at Harbour Provisions; the rest is at Thread and Timber.
- Residents lie in bed under the covers at night instead of standing against the wall.
- Leave a building from the doorway itself instead of a tile short of it.
- Unexplored land outdoors is dark at night instead of showing at full brightness.
- Inn guests sit on the chairs and stools at their table.
- The local test time limit is 60 seconds, so a busy release host no longer fails healthy tests. CI keeps 15 seconds.

This is the first version released with the 0.95.0 changes below.

## Root 0.95.0 / Game 0.67.0 / World 0.43.0 / Sim 0.45.0 — First-hour fixes

- Hold a piece of furniture to see where it will go, then press F to place it.
- Skills that are not built yet are hidden and no longer take points. A planned skill you already own stays visible, and resetting the tree returns its points. Surefooted and Cartographer can now be learned.
- A knockout in the open world leaves you Winded: half Vigour recovery for 90 seconds. Delves still restore the vitals from before the run.
- Bob names the fruit he needs and both buyers for the first bottle. The help book gives the right anvil key and repair cost.
- Signing in no longer waits for artwork to load, so it can finish in a background tab.
- Two always-on player views no longer rerun on every world tick. The game stops retrying in a loop when it cannot read a world message.
- The experimental WebGL renderer can light the world on the GPU. It stays off by default.
- Update Vitest to 5.1.2 and Vite to 8.4.5.

## Root 0.94.0 / Game 0.66.0 / World 0.42.1 — Field maps and Cinderwake

- Craft a Pocket Compass at a workbench, then use it with coal and two pieces of leather to make a Field Map. Carry it and press M or tap MAP outdoors to see the places explored in this browser.
- Bow shots account for elevation and draw strength. Arrows stay visible while their sprites load.
- Zoomed-out views reuse painter entries in dense areas. Cinderwake has continuous cliff faces, rounded lava banks and a stone bridge over the flow.
- The Wooden Boat has a new hull and animated oars. The larger fleet designs and timber variations are available in the art tools only.
- Upgrade Node to 26.15.1 and the SpacetimeDB SDK and generated bindings to 2.19.0. Deploy the matching server, game and Studio together after a restore rehearsal.

## Root 0.93.0 / Game 0.65.0 / World 0.42.0 / Sim 0.44.0 — Exploration and village work

- Explore the islands to remember terrain and buildings. Live actors disappear beyond sight, and the client stops listening for changes to areas left behind.
- Engine 0.35.0 reduces offscreen drawing, reuses lighting and shadow work while scrolling and batches terrain cache updates.
- Residents remember conversations, serve evening meals and can accept paid workshop shifts. Fund a workshop and hire from Staff & Treasury.
- Send freight by cart and ship to Cinderwake or Orchard’s north coast. Manifested cargo stays in the hold until delivery or recovery. New homesteads leave room around doors and return landings.
- UI 0.60.0 and Studio 0.25.0 improve touch navigation, compact inventories, commands and inspector panels.
- World bindings 0.29.0 include private shipment and workshop views, their commands and resident dialogue greetings. The world update requires a stored schema migration. Yarrow Fold remains an inactive candidate.

## Root 0.92.0 / Game 0.64.3 / World 0.41.3 / Sim 0.43.3 — Magic progression and mobile controls

- Earn Magic experience with Firebolt, Summon Rain and Wisp Light. Twelve perks change how the spells work. World bindings 0.28.0 include the private record of daily spell practice.
- UI 0.59.0 adds a larger skill tree and a scrollable list with ranks and prerequisites. On touchscreens, open Skills or Quests from Menu. Rotating the screen keeps the selected skill.
- UI 0.59.3 enlarges the skill navigation targets on phones, wraps long replies and lets you swipe through Studio tools in UI Lab and browse districts in portrait or landscape.
- UI 0.59.4 lets you scroll Settings and Help by touch, keeps the selected tab when switching input devices and gives phone controls more space.
- UI 0.59.5 shows touch instructions in Help and explains how to earn Magic experience.
- UI 0.59.6 separates skill branches on short screens and positions names under their icons when space allows. Phone previews now use the current Magic and Help windows.
- Use touch controls for cargo, crafting, trade, conversations, job offers, spells, workshops and railways.
- Game 0.64.3 refits the game after a rotation while typing and points touch players to the purse for cargo and the hammer for building.
- Studio 0.24.2 brings shared frames and controls to the editor, simplifies navigation on phones and improves map, tile, object and town editing. Scroll through character controls and outfits separately and read full equipment names.
- Studio 0.24.3 keeps command search open and reflows results when the phone keyboard opens or the screen rotates.
- Engine 0.34.3 skips lighting for offscreen sprites, keeps their shadows and reduces directional lighting work. The client avoids repeated chunk scans and batches cache metadata reads. Press F3 to inspect frame pacing.
- Engine 0.34.4 reuses the geometry of visible static scenery while continuing to update animated objects and streetlamps.
- Engine 0.34.5 reuses lighting buffers as the camera moves across terraces and avoids per-sprite allocations.
- Sim 0.43.2 reuses sorted terrain during map publication and indexes field orders for faster archive reconstruction.
- Sim 0.43.3 skips unused terrain scans when movement uses legacy collision. Traversal comparisons remain available to diagnostics.
- Map loading now indexes prefab references and sorts terrain once. Publishing reuses the previous map during validation and placement checks.
- On phones, pan and zoom the map, open More for history and resizing, and scroll narrow palettes. In the game, workshop and rail controls clear the hotbar and you can donate apples by tapping near Bramble.
- The server reuses compiled behaviours and validated collision data and avoids reparsing identical map copies during publication. Willowharbour households earn fractional wages for attendance and need fewer sponsored purchases.
- Assets 0.33.0 and Tools 0.27.0 include the 13 Magic icons and their generator.

## Root 0.91.0 / Game 0.63.0 / World 0.40.0 / Sim 0.42.0 — Village services

- Willowharbour funds attendance pay for thirteen more posts. Workers can earn relief wages, and production and hauling keep their existing payments.
- Cooks can brew orchard tea from merchant fruit. Residents can pay for bedside care. Weather, local terrain and shelter affect warmth and thirst.
- Studio 0.23.0 and world bindings 0.27.0 let an authorized operator start, pause or resume one additional reviewed town. A private table retains its revision. Saving a draft or staging a revision leaves the schedule alone.
- Assets 0.32.0 includes the offline Yarrow Fold candidate. Its buildings and residents require separate map and content review before activation.

## Root 0.90.0 / Game 0.62.0 / World 0.39.0 / Sim 0.41.0 / Engine 0.34.0 — Village routines and shared work

- All 16 residents can travel between their posts and assigned homes, including ferry crossings and the public Delve lobby entrance. Private cupboards are reserved for their tenants.
- Workers can cover staffed counters and queue for shared facilities. Residents check their budgets and available meals or tea before leaving work. Only completed purchases restore needs.
- The inn board and conversations share shortage contracts, delivery claims, payments, reputation and eligible recipe rewards. Players can contribute orchard tea at the kitchen.
- Residents show everyday activities and mood, and players see each other’s equipped armour.
- Studio 0.22.0 supports rehearsing, reviewing and saving town revisions. Saving a revision leaves the active roster unchanged.
- Assets 0.31.0, UI 0.58.0 and world bindings 0.26.0 include the lobby connection, character layers and network updates.

## Root 0.89.2 / Game 0.61.1 / World 0.38.1 / Sim 0.40.1 / Engine 0.33.1 — Conveyor, lighting and shoreline fixes

### Large map drafts (Studio 0.21.2)

- Studio compresses large map drafts so the published island and local edits fit in browser storage and reopen offline (BUG-097).

### Connected belt placement

- Preview every belt and the total wood cost while dragging. Release to build the whole run once. A blocked, unaffordable or cancelled run spends nothing (BUG-102).

### Firebolt release

- Keep the ash staff and wand in the same hand as Firebolt leaves the caster (BUG-103).

### Wooden Boat boarding (Assets 0.30.1)

- Board a Wooden Boat from the same three-tile range used to launch it (BUG-104).

### Dynamic lighting

- Index map emitters and animated shadow sources, reuse moving camera buffers and project light once per ground plane to reduce stationary and moving frame spikes (BUG-105).

### Cinderwake sea

- Blend deep water into the ocean around Cinderwake’s shores and skerries in Studio and the game (BUG-099).

## Root 0.89.1 — Release sign-in renewal

- Refresh the release session immediately before applying content to the restored world and production. A failed refresh stops the content update.

## Root 0.89.0 / Game 0.61.0 / World 0.38.0 / Sim 0.40.0 / Assets 0.30.0 / World Bindings 0.25.0 — Mechanical workshops and railways

- Add hand milling, steam and water power, gearboxes, conveyor routing and jam recovery to the simulation.
- Plan connected runs across plots and excavated mines, check every tile and reject a blocked or unaffordable belt as a unit.
- Open Workshop on a private plot or in its excavated cellar. Finish a hand-milled batch to unlock powered machinery and use station water for steam in dry mines.
- Build rails and signals, ride a minecart or board a steam train. Choose automatic loading or unloading per scheduled stop. The train keeps cargo that will not fit.
- Save workshop stock, rail networks, freight and passenger positions through the world server. Include native workshop and railway art packs.

## Root 0.88.0 / Game 0.60.0 / World 0.37.0 — Willowharbour working day, transport and magic

- Give twelve Willowharbour residents homes, beds, walks, shifts and breaks. Show modular outfits and portraits for players and eight residents.
- Take paid fish deliveries from Nell during her shift and restock the Willow Lantern kitchen. Preserve existing farm batches across unrelated catalog edits.
- Dispatch Bramble with two apples from the stable. Residents and players share the cart’s moving footprint.
- Build the Orchard Sloop at a workbench and sail with a persistent 16-slot hold. Wooden Boats keep their eight slots.
- Learn Firebolt, Summon Rain and Wisp Light from a primer. Cast with a wand or staff and repair either at an anvil.

Workspace versions include Assets 0.29.0, Engine 0.33.0, Sim 0.39.0, UI 0.57.0, World Bindings 0.24.0 and Lifecycle Authoring 0.17.0.

## Root 0.87.4 / Assets 0.28.2 — Cinderwake quay, paving and Willowharbour carts

- Compose a modular cinderblock quay, four bridges and volcanic groves. Anchor the summit lights to the bridge crossings and darken the cliffs against a continuous basalt floor.
- Lay reusable masonry with solid mortar and transparent edges over the ground. Join animated surf around stepped shoreline corners and back the sea outlets with basalt.
- Rehearse both loaded horse-cart journeys offline, including blocked roads, recovery and delivery receipts.

## Root 0.87.3 / Assets 0.28.1 / Engine 0.32.1 — Island routes and lavafalls

- Fit the seven inland lavafalls and two sea outlets to Cinderwake’s cliffs. Add animated lava, surf, basalt formations and summit lighting to the island art library.
- Open both Willowharbour freight routes in the offline map by moving six pickets and checking loaded cart turns and unloading spaces.

## Root 0.87.2 / Sim 0.38.0 / World 0.36.0 / World Bindings 0.23.0 — Willowharbour delivery routes and ship cargo

### Willowharbour delivery routes

- Trace a porter from home to the landing, fish desk and inn kitchen on an offline map with `npm run sim:harbour-supper -- <candidate-map.json>`. Compare the ordinary shift with dispatch timed for the cooking fire and substitute worker.

### Ship cargo

- Press **I** while piloting your Wooden Boat to open its eight-slot hold alongside your backpack. Shift-click to load or unload, split stacks, filter and sort cargo.
- Each boat keeps its own cargo between trips. If it sinks, the owner recovers the contents through inventory overflow.

## Root 0.87.1 / Sim 0.37.5 / Tools 0.26.3 — Resident choices and delivery jobs

- Rehearse the Willow Lantern supper with resident decisions, reserved fish, payment on delivery and interruptions. Render the modular wardrobe proof with `npm run sim:wardrobe -- output.png`.

## Root 0.87.0 / Game 0.59.0 / UI 0.56.0 / Engine 0.32.0 / Assets 0.28.0 — NPC conversations

- Introduce bottom-screen conversations with a speaker portrait and progressively revealed speech. Enter or the reveal button finishes the text before replies become available. Players can navigate with arrow keys, number shortcuts or touch.
- Ask Mara about the window seat at the Willow Lantern to follow two paths through a new story.

## Root 0.86.4 / Sim 0.37.4 / Tools 0.26.2 — Overnight inn rehearsal

- Follow two Willow Lantern residents from check-in through sleep and their return outside in the offline Living World report. Test blocked walks, stale reservations and recovery from a saved journal.

## Root 0.86.3 / Sim 0.37.3 / Tools 0.26.1 — Living World people and places

- Add an offline item supply report and a two-town rehearsal for service shifts and overnight visits to the Willow Lantern.
- Render Willowharbour’s industry districts and Cinderwake’s summit together on the archived island map. Check each edit’s boundaries, replay the combined map delta and walk both ways to ferry, work and encounter stops. This offline check leaves the released world unchanged.

## Root 0.86.2 / Game 0.58.2 / Studio 0.21.1 / Engine 0.31.1 / Sim 0.37.2 / World 0.35.1 — Living World Stage 0

- Add `npm run sim:living-baseline` to replay open and disrupted supper deliveries in two isolated fixture towns. Capture the bootstrap roster and content hash, exercise the shared cooking processor, and verify checkpoint recovery without connecting to a world.
- **BUG-093** — Restore applied Items edits for the same editor and environment after refresh. Block publication against a changed base and warn when browser storage fails.
- **BUG-092** keeps Narrative, World Tables, Pack and Tiles edits when another author publishes. Rebase unrelated changes before publishing. Overlapping edits stay blocked.
- **BUG-084** keeps publication errors visible until dismissed. Content tools distinguish a submitted change from a verified revision and keep rejected Items edits available for retry.
- **BUG-094** reduced window movement work in surface decoding, light classification and projectile collision. Chunk decoding now preallocates obstacle records and uses native SHA-256 when available in Node. The wire format and timing budgets are unchanged.
- Studio and map publication now reject edits that break slope support or require unavailable transition art. Existing map warnings and movement rules remain unchanged.
- Search for Cinderwake assets across the object and exact tile palettes. Add `animated` to isolate timed clips. Map thumbnails now follow the animation clock without changing the saved placement.

## Root 0.86.1 / Game 0.58.1 — Recover terrain authority subscriptions

- **BUG-089:** retry a failed terrain-authority subscription on the existing WORLD UPDATING retry cadence, so a transient failure can recover without a reload. Keep pending and healthy subscriptions intact, wait for replacement authority before serving terrain, respect maintenance mode, and ignore obsolete callbacks.

## Root 0.86.0 / Game 0.58.0 / Studio 0.21.0 / Engine 0.31.0 / World 0.35.0 / Assets 0.27.0 — Native island world designs

- Prepare both reviewed island designs against the live authored map: Willowharbour coves and headlands; Cinderwake's three real cliff shelves, continuous masonry curbs, buried paving patches, lava blends, full native waterfalls, shore foam and fire-tree scenery. Preserve existing buildings, world fixtures and encounter coordinates.
- Import complete 3/5/7-column licensed lava waterfall poses with native emissive pixels, so elevation projection keeps intake, wall flow and impact together.
- **BUG-088:** align ground tile stamps with logical cells and their lighting transforms; prevent underlying lava from showing through one-pixel seams without changing cliff depth, cutaway or movement.
- Bound authored map publication at 16 million characters for native scenery; retain full validation, revision/hash guards and atomic map-plus-chunk publication.
- Provide deterministic editable candidates, real-engine before/after captures, scoped deltas, full-hitbox access checks including all ten town approaches and Cinder encounters, and offline verified chunk preparation. Live application remains a separate reviewed deployment/publication step.

## Root 0.85.1 / Engine 0.30.2 — Native ground emission

- **BUG-086:** preserve native emissive spans before item alpha and cutaways in Canvas ground lighting and WebGL ground-field partitions. Keep cooled pixels lit, partial alpha intact and rotated/reflected ground light coordinates correct.

## Root 0.85.0 / Studio 0.20.0 / Sim 0.37.1 / Assets 0.26.0 / Tools 0.26.0 — Authoring and native art batch

- Select, move, duplicate and delete authored prop groups as one undoable operation. Preserve relative transforms, complete-footprint bounds, locked/hidden safety, joined-fence geometry and guarded publication.
- **BUG-081:** compact Items library header controls so the complete publication footer stays reachable at 720×540 with the workspace toolbar.
- **BUG-083:** retain the same author's staged Items draft, selection and note across verified heads and reconnects; preserve conflict/rebase/acknowledgement checks and publish through the current authorized adapter.
- **BUG-082:** mark item `onUse` optional only in the authoring field graph so valid omitted arrays can be edited; preserve runtime parser defaults and reject malformed present values.
- Register native volcanic banks/scenery, complete shrub and column crops, foam, and exact lavafall emission masks. Add editable island design exports, actual engine captures and a lighting proof; visual drafts do not replace the published world or implement playable slopes.
- Add reproducible natural-cliff/slope movement and native-rendering investigation fixtures. Preserve existing golden recorder digests, terrain rules, live map/content and database schema.
- Integrate owner-reviewed PRs #318, #319, #320, #321, #322 and #324 with original branch ancestry; reconcile package/lock metadata and retain the reviewed Studio UI-kit build guard.

## Root 0.84.1 / Studio 0.19.1 — Readable startup status

- **BUG-085:** put connection, sign-in and failure text on the reviewed neutral UI-kit frame, wrap status messages within a responsive card and retain keyboard-operable retry. Connected sessions keep the workspace open while the map displays its own verified-loading status; other authoring tools remain reachable.

## Root 0.84.0 / Studio 0.19.0 — Studio workspace controls

- Expose canvas workspace view, command and layout controls, including narrow-screen Library/Inspector switching, named layouts and reset. Keep connected content tools reachable while the map loads; map startup presents its own verified progress and retry state.

## Root 0.83.1 / Studio 0.18.2 — Verified Studio startup recovery

- **BUG-079:** exclude immutable chunk and atlas-index requests from Studio dynamic proxy limits while retaining protected-route limits. Retain verified chunks across retries of the same publication and separate map loading errors from content/connection readiness.

## Root 0.83.0 / Client 0.57.0 / UI 0.55.0 — Illustrated player guide

- Refresh the help book into 27 player-facing topics across Basics, Crafting, World and Adventures. Explain current activities, storage, equipment, gathering, food, weather, travel, trade, progression and expeditions; remove administrative commands and server/debug details.
- Illustrate all processing stations, workbench and anvil with existing lazy-loaded item art and readable process captions. Narrow pages stack figures and captions. Recipe patterns remain in the recipe book; ordinary crafting and special learned requirements are explained without ingredient formulas.

## Root 0.82.0 / World 0.34.0 / Sim 0.37.0 / Assets 0.25.0 — Basic starter recipe guides

- New characters begin with book entries for planks, sticks, four wooden tools and a workbench. Knowledge is authored beside the starter loadout, validated against active recipes and granted once during creation. Returning characters and starter items are unchanged; ordinary pattern crafting and special learning requirements retain their current rules.

## Root 0.81.9 / Client 0.56.4 / UI 0.54.6 — Remove Rewards and Character menu entries

- The Escape menu no longer offers Rewards or Character. Reward collection remains available with O; the Character book remains available with P and its other existing controls.

## Root 0.81.8 / Client 0.56.3 / UI 0.54.5 — Stable hold-Tab player roster

- **BUG-077:** a roster opened by holding Tab consumes Tab key repeats without cycling focus; a roster opened through the HUD retains keyboard focus navigation. Releasing the held key still closes only a hold-open roster.

## Root 0.81.7 / Client 0.56.2 / UI 0.54.4 — Contained crafting requirement

- **BUG-076:** missing-station and skill requirements wrap within the crafting pattern pane, keeping the bench width stable when a locked result appears.

## Root 0.81.6 / World 0.33.2 / Tools 0.25.6 — Map restore preserves advancing time

- **BUG-075:** guarded map restore excludes only the two clock fields it never writes from its operation comparison, so normal ticks no longer stale its preview. All other world fields, map/archive identity, authorization, fingerprint, expiry, atomic publication and audit guards remain enforced; other admin world operations retain their full clock guards.

## Root 0.81.5 / Tools 0.25.5 — Guarded rehearsal restore preview retries

- **BUG-074:** the isolated history rehearsal retries only a definite reducer revision conflict with a fresh preview and mutation id, at most five attempts. Auth, invalid fingerprints, unknown failures and ambiguous timeouts stop immediately; bounded diagnostics identify admin codes, preview/commit/audit phases and attempts. Server guards are unchanged.

## Root 0.81.4 / Tools 0.25.4 — Safe history rehearsal failure diagnostics

- **BUG-073:** isolated history acceptance records fixed operation/row phases and recognizes exact known SDK and timeout codes. Unknown error text, bodies and credentials remain redacted; primary failures survive reconnect cleanup, and acceptance gates stay strict.

## Root 0.81.3 / Tools 0.25.3 — Rejoin capture across public map retirement

- **BUG-072:** rejoin capture explicitly selects the old public map HTTP SQL transport or the new public digest view from deployed schema, retaining all 44 continuity surfaces, exact document digests and audit pins. New private map bodies are never a fallback.

## Root 0.81.2 / World 0.33.1 / Sim 0.36.2 / Tools 0.25.2 / Studio 0.18.1 — Exact authored history across runtime hydration

- **BUG-071:** authored chunk archives retain historical landmark roles and suppression representation separately from current-content runtime values. Restore and audited inverse validate current content before retaining exact archived authoring identity; completeness and hash gates remain strict.

## Root 0.81.1 / Tools 0.25.1 — Isolated history inputs for repository tests

- **BUG-070:** repository tests no longer inherit the release's static-history opt-in/report. The actual isolated schema-only rehearsal keeps those inputs and its complete history gates.

## Client 0.56.1 / World 0.33.0 / Sim 0.36.1 / World bindings 0.22.0 / Tools 0.25.0 / Studio 0.18.0 — Static world S7c: private map base and chunk-manifest history

**Schema migration with verified history conversion.** Option C retains one private server map base; public clients and Studio read chunks. Content remains unchanged. Client chunk runtime stays on.
- **Public retirement (#302):** `live_map_document` becomes private. A metadata-only `liveMapHead` view supplies exact document SHA-256 and audit pins for strict reconnect continuity; authorized tooling reads the private base through an admin procedure.
- **Manifest history:** private archives retain stable revision IDs and shared blob references. Backfill reconstructs exact historical bytes before clearing old document copies. Restore and undo atomically repin the map and serving chunks; stale content/art refuses until rematerialization.
- **Copy retirement:** restore audit bodies become verified history references; obsolete restore preview receipts clear only after exact archive verification. Counts/checks reject missing archives, remaining copies and empty history.
- **Studio:** remove the whole-document subscription/fallback, reconstruct from verified chunks, retry a failed head with bounded backoff, cap HTTP/SDK reads and abort stale sibling work. World Control uses stable history IDs.
- **Operations:** guarded isolated history/backfill/restore/inverse/privacy/reconnect rehearsal runs after the unchanged production parity capture when `WORLD_RESTORE_STATIC_MAP_HISTORY=run`. Failures stop before production; long backfills rotate credentials through the shared lock.
- **Compatibility:** the shared reconstruction helper uses a SpacetimeDB-compatible property check. Generator drafting and other spaces (S8) remain outside this release.
- Workspace 0.81.0. Design, migration acceptance and exact commands: [S7c option C](https://wiki.orchard.dastari.net/Roadmap/Static%20World%20S7c%20Option%20C), [Private server map base](https://wiki.orchard.dastari.net/Decisions/SW-D4%20Private%20Server%20Map%20Base).

**Release acceptance:** full retained CI, guarded schema-only MIGRATION with fresh backup/rehearsal, complete production history check, signed-in Studio/game proof and `world:static:readiness -- --require step6`. Restore the compatible verified migration backup for rollback.

## Root 0.80.1 / Tools 0.24.11 — Quiesced static history rehearsal atlas

- **BUG-069:** the isolated S7c history rehearsal reads the validated local candidate atlas while the public frontend is stopped. It records the exact atlas digest and refuses malformed, redirected or changed bytes before production can publish.

## Client 0.56.0 / World 0.32.0 / Sim 0.36.0 / World bindings 0.21.0 / Tools 0.24.10 / Studio 0.17.0 — Static world S7b: Studio publishes the island and its chunks together

**Schema-only migration release.** Adds the atomic map/chunk reducer, a member blob-read procedure and the private staging table. Content is unchanged. Client chunk runtime remains on.
- **Server chunk authority (#294):** published chunks are the only topside source. Unservable publications freeze topside safely; traversal-policy lag keeps serving the pinned publication. Fresh-world resource seeding ignores planted and hearth rows.
- **Browser materializer (#295):** Studio builds the same verified chunks as the host, in a browser worker; the parity bytes remain unchanged.
- **Atomic publication (#296):** map revision and complete chunk heads commit in one transaction. Staging has per-sender quotas and expiry; blob reads are member-only and bounded. Map-grant holders retain the authorized default publication right.
- **Client blob fallback (#297):** missing host-served blobs load from the database and are verified before caching, with bounded requests and the current connection.
- **Publishing tools (#299):** install database-backed blobs on the host; authored-document chunk publications reconstruct editable maps. The first authored republish changes all 169 blob hashes.
- **Studio Publish (#298):** prepare, build, check, upload changed chunks and go live together, with the progress-button renders shown on the wiki. Failed publishes retain the draft and leave the live world unchanged.
- **Studio reads chunks (#300):** verified chunk publications reconstruct the editable map. The whole-document fallback remains until the separately reviewed S7c privacy/history migration.
- Workspace 0.80.0. Design and review: [Static World Conversion](https://wiki.orchard.dastari.net/Roadmap/Static%20World%20Conversion), [Owner Review 2026-09-30](https://wiki.orchard.dastari.net/Roadmap/Owner%20Review%202026-09-30), [S7b review](https://wiki.orchard.dastari.net/Roadmap/Static%20World%20S7b%20Review%202026-09-30).

**Rollback:** restore the previous compatible module/client or the verified pre-migration backup. Server chunk authority off is a maintenance freeze; a pre-S6 client alone is no longer a rollback target after #294.

## Client 0.55.0 / Engine 0.30.1 / World 0.31.3 / Sim 0.35.3 / UI 0.54.3 / Tools 0.24.9 / Studio 0.16.22 — Static world S6: true chunk streaming and art by need

**Routine release: client and world code, no schema change.** Chunk heads are republished, because the atlas index changes.
- **Generator-free leaves (#278):** survival rules move into a generator-free leaf, and terrain imports are sampling-only. No behaviour change.
- **Server keeps serving the pinned chunks (#279):** while the map or content lags, the server serves the pinned chunk publication (SW-D2). `stale_generator` still refuses.
- **Client retirement (#280):**
  - The client no longer subscribes to the whole `live_map_document` and no longer bundles the terrain generator; CI enforces a generator-free bundle.
  - Topside draws and collides only from the chunks around the player.
  - When the chunk runtime can't serve, players see "WORLD UPDATING" with a 5 s retry, never a frozen or broken world. During a republish, the previous revision keeps serving.
  - Homesteads read the published chunks, on both server and client.
  - Owner accepted two apple trees replacing birches beside a lake at homestead 10000.
- **Atlas packs (#282):** world art comes from per-area packs, prefetched from the chunks around the player, instead of one consolidated atlas.
- **Art by need (#284, owner approved as measured):**
  - Startup loads only the UI, the player body and the missing-item icon. Everything else loads when first drawn.
  - The 27 MB player pack is split.
  - Decoded atlas memory at spawn falls from 110 MB to 67 MB.
  - Cold first arrival may take a few seconds longer.

**Rollback** after this release is server chunk authority `off` plus the last pre-S6 client dist (Client 0.54.1). An `off` or `shadow` build of S6 code only shows "world updating", and the lanes refuse it.

## Client 0.54.1 / UI 0.54.2 / Sim 0.35.2 / World 0.31.2 / Studio 0.16.21 / Assets 0.24.2 / Lifecycle authoring 0.16.4 — Uncapped Storage step 5 (part 2): 65,535 ceiling, Traveller's Pack

**Routine release: content, client and world code. No reducer signature change, no schema change, no data migration.**
- **Ceiling raised (#290):** chest and placeable slot counts, stash capacity and bag capacity all accept up to 65,535. The equipped bag alone sets backpack capacity: 8 with no bag, and debug slots still count. Trade, merchant and inventory panes are sized from it and stay virtualised, with at most 25 slot nodes even for a 1,000-slot bag.
- **Traveller's Pack (#291, owner approved):** a 32-slot uncommon back-slot bag, made at the workbench from the Starter Backpack, 5 leather, 2 rope and 1 chain links, selling for 185. Its pane scrolls.
- **New-player loadout by container (#289):** the starter kit is placed by container and index rather than the legacy global slot numbers. New characters get the same kit in the same cells. Content may also author `cell` / `selectedCell`.

## Client 0.54.0 / UI 0.54.1 / Sim 0.35.1 / World 0.31.1 / World bindings 0.20.1 / Studio 0.16.20 / Assets 0.24.1 / Tools 0.24.8 / Lifecycle authoring 0.16.3 — Uncapped Storage step 5 (part 1): whole-container panes, barrel scrolling, no global-slot adapters

**Routine release: content, client and world module together; no schema change or data migration.** Inventory protocol 3: open tabs from before this release get UPDATE REQUIRED for inventory actions and must reload.
- **Container-addressed carried cells (#287):**
  - Loadouts, expedition readiness, bow ammunition (hotbar first, then backpack by index), the merchant deed check and behaviour item references read `player_container_cell` rows directly.
  - `use_selected` sends `equipmentIndex` (0–9) instead of the legacy global slot.
  - `legacy-global-slots.ts` and the world's legacy-slot adapters are deleted. The deed check now also sees backpack cells past 20.
- **Whole-container panes (#285):** the chest, barrel and hearth stash frames bind `entitySlots: 'all'`, so each window shows every slot its object has (16, 8 and 20 today; nothing changes on screen). Clients from 0.52.1 onwards parse this.
- **Content refresh (#285):** a client that can't parse live content now offers **RELOAD** ("GAME CONTENT HAS CHANGED. / RELOAD TO UPDATE.") instead of a retry that could never succeed.
- **Barrel scrolling (#286):** a station's multi-cell pane with more cells than its authored columns × rows scrolls like a chest's contents. Today's 8-slot barrel is unchanged.

## Client 0.53.0 / UI 0.54.0 / Sim 0.35.0 / World 0.31.0 / World bindings 0.20.0 — Uncapped Storage step 4: container-scoped storage (migration release)

**Schema migration release: new tables, with a one-time migration of all items.** The migration lane runs with `WORLD_RELEASE_CONTAINER_CELL_MIGRATION=run`.
- **Storage addressing (#274, #275):** every container (hotbar, backpack, equipment, crafting, stash and each placeable) has its own `u32` index space, in the new sparse tables `player_container_cell` and `placeable_container_cell`. Only occupied cells are stored.
  - Equipment keeps fixed indices, and the main hand stays selected slot 33 as a named constant.
  - This removes the fixed global slot layout, so a bigger bag no longer shifts other slots.
- **Migration (#275):** players are moved on connect or by an owner/admin batch in one transaction, including old hotbar and equipment layouts. Placeables are copied with receipts (counts and fingerprint).
  - Independent legacy-versus-cell fingerprints for players and placeables must match the rehearsal before traffic returns.
  - The old tables are kept but no longer written; nothing is deleted.
  - Backpack and stash stacks past capacity spill to overflow. Retired or over-max stacks are handled without stalling a player or the tick.
- **Protocol 2 (#275, #276):** older clients are refused and see "Update required" with a Reload button.
- **Client (#276):** the global-slot references are replaced by container addressing, and the bindings are regenerated with `u32` indices.
- **No visible change at 20 slots.**
- **Rollback:** after traffic returns, rollback means restoring the pre-publish backup; never republish the previous module.
- Workspace 0.78.0.

## Client 0.52.1 / UI 0.53.1 / Sim 0.34.0 / World 0.30.6 / Studio 0.16.18 — Uncapped Storage step 3: whole-container panes, 256-slot ceiling

- **Uncapped Storage step 3 (#272):**
  - **Whole-container panes:** frames can bind `entitySlots: 'all'`, a pane over every slot of the open chest, barrel or stash, scrolling with the authored `rows` as the visible rows. The server derives each container's size from its own content registry and applies frame slot rules to exactly those slots.
  - **Backpack pane:** it binds the whole accessible capacity.
  - **Ceiling:** a placeable's `container.slotCount` and the stash's `stashCapacity` accept up to 256, the storage limit until the step-4 migration. The Studio field help explains the range.
  - **Trade and merchant sell:** they guard each cell as currently bound, so large scrolling panes work.
  - **Content unchanged:** the chest, barrel and stash frames keep their slot lists. Switching them to `'all'` ships later with a client refresh.
- **Legacy chests:** legacy `world_chest` rows are always sized by the fixed chest storage (16).
- Workspace 0.77.0.

## Client 0.52.0 / UI 0.53.0 / World 0.30.5 / Studio 0.16.17 / Tools 0.24.6 — One player-inventory pane everywhere; scrolling storage grid

- **BUG-067: every window that shows the player's inventory uses the one shared pane (#264, #265, #266, #269), as the owner decided.**
  - The hearth stash, trade and merchant Sell join the inventory, chest, crafting and station windows. All of them have the same filter and sort, empty cells always visible, and the same footer hotbar showing the selected slot.
  - Trade disables items that can't be traded and greys the sort button during a live trade.
  - Merchant Sell picks from your bag, capped at what you carry.
  - Stash sort is enabled.
  - Any entity window, including new Studio-authored frames, is drawn by the kit; the legacy host-drawn inventory windows are deleted.
  - A boundary test fails if any surface draws the player's inventory another way.
- **Uncapped Storage step 2 (#270):**
  - The kit inventory grid virtualises large containers: a 1000-cell pack keeps about 25 slot nodes.
  - Keyboard paging (PageUp/PageDown, Home/End, arrow keys) and gamepad shoulder paging.
  - Drop-check verdicts are keyed by container and index.
  - The host slot model is keyed by container and index, with no fixed caps.
  - Nothing looks different at 20 slots.
- Workspace 0.76.0.

## Client 0.51.0 / UI 0.52.1 / Sim 0.33.7 / World 0.30.4 — Static world: the client runs on chunks (S5c activation); bow arrows from reachable cells

- **Static world S5c activation (#259).**
  - The client is built with the chunk runtime `on` (`CHUNK_RUNTIME_ACTIVATION_RELEASE = s5c-client-activation-20260928`). It follows the server's `chunkAuthority`, which has been `on` since 2026-09-27 21:35Z.
  - With a matching publication, terrain, collision and map records come from the published chunks, through the bounded chunk store.
  - Rollback: server `off` makes clients fall back at once. The previous client can be restored from the release rollback directory.
  - The repository's `orchard-frontend.service` gains `ORCHARD_WORLD_CHUNK_DIR`, matching the host drop-in.
  - Every later release must state the client chunk mode explicitly (G6).
- **BUG-068: a bow draws arrows only from the hotbar and the accessible backpack (#261),** as expedition readiness counts them. It never draws from the crafting grid or from cells stranded past a smaller bag.
- Workspace 0.75.0.

## Client 0.50.0 / UI 0.52.0 / Engine 0.30.0 / Sim 0.33.6 / World 0.30.3 / Studio 0.16.16 — Chest filters, Basic object light, one capacity rule

- **BUG-064: windows don't trap the keyboard in a text field (#253).**
  - Opening a chest no longer focuses its Filter.
  - The focus ring shows only for keyboard use and fits the whole field.
  - DOM focus returns to the game when a window or the chat input closes, so E, I and Escape keep working.
- **BUG-065: each inventory pane has its own filter and sort (#254),** the same component as the inventory window. Filtering hides only non-matching items; empty cells always stay visible as places to put something (owner decision).
- **BUG-066: a failing retained screen no longer aborts the whole frame in production (#255).** It is skipped, reported once to error telemetry, and still fails loudly in development and tests.
- **BUG-061: Basic lighting keeps object light (#260).** Light sources get cheap, hard-edged, two-step, world-anchored pools, with no blur and no flicker (owner-approved look).
- **BUG-056: one backpack capacity rule (#258).** The recipe book, expedition preparation, trade and merchant sell all use `accessibleBackpackCapacity` (Uncapped Storage step 1). The expedition part is server-side.
- **Release lanes (#256):** the guarded full lane scopes and asserts the client chunk-runtime mode, like the routine lane. The served-audit fetch retries.
- **Tests only (#239, #249):** the static-world S4g browser acceptance harness and the S5c rollback drill.
- Workspace 0.74.0.

## Client 0.49.0 / UI 0.51.0 / Studio 0.16.15 — Chest and workbench fixes, Escape, alt-tab, flash, chat icon

- **BUG-058: chest window didn't open after "Chest opened" (#251).** Replacing an active placeable session (for example workbench to chest, or chest to chest) delivered the new session before the old one's removal, and the client cleared both. Removals now only clear the placeable that is still current, so chest windows open reliably.
- **BUG-059: using a workbench opens the crafting grid (#247).**
- **BUG-060: Escape closes the topmost open surface (#252)** before opening the menu: window, trade, NPC, roster, build palette or chat input. A closing chest or station isn't reopened.
- **BUG-062: coming back to a hidden tab no longer shows "Restoring your world" (#250).**
  - The client keeps its presence heartbeat for up to 4 minutes hidden, so the player stays in the world, like an AFK player.
  - A longer hide goes offline once, not repeatedly, and resumes at once on return.
  - A socket that died while hidden now surfaces about 6 s after return.
- **BUG-063: the statistics chapter survives a statistic listed twice (#248).** Stop-gap: duplicates are merged, and both row ids are logged once to find the cause.
- **BUG-057: the public chunk-runtime audit lists modules relative to the repository (#244).** No host paths.
- **The refused-drop flash is drawn above the held stack (#245),** as in the owner's mock.
- **The HUD chat button is a ghost icon (#246):** glyph only. The CHAT hint sits beside it, clear of the chat log.
- **Item slot S4 (#234):**
  - trade items that can't be offered are disabled;
  - locked slots show their red corners on hover;
  - backpacks show exactly their capacity (owner decision).
- **Release lane (#243):** the routine release scopes and asserts the client chunk-runtime mode (static world S5c G3/G6).
- Workspace 0.73.0.

## Workspace 0.72.0 — Static world S5c operator tooling (scripts only)

- **`npm run world:chunks:authority` (#240).** A new operator tool for chunk authority:
  - `status`: shows the mode, the publication and the generator stamp.
  - `audit --report`: runs `auditChunkAuthority`.
  - `set <mode>`: switches the mode. It needs an exact confirmation string and waits for the flag row to change.
  - `dump`: writes the manifest and the heads.
  - `logs`: summarises the module-log shadow events.

  It uses the dev-account token file and accepts only the canonical host for production. Reports are written 0600, and tokens are redacted. A lost connection or a missed deadline fails with a non-zero exit, never 0. The README documents where the module logs are.
- **Stale publications and parity (#241):**
  - `world:chunks:publish check` reports a missing or wrong generator stamp as stale (`generator`), matching the server's `stale_generator`.
  - The parity gate gains `--require-published`.
  - The publish pipeline gains `--candidate-out DIR`, which saves the exact candidate that gets staged.
- No game, world or client change.

## Client 0.48.5 / Sim 0.33.5 / World 0.30.2 — One backpack capacity rule (BUG-054); client follows the chunk authority switch (BUG-053, BUG-055)

- **BUG-054 (#235).** The client and the world server now use one shared rule for backpack capacity, sim `accessibleBackpackCapacity`. It gives at least 8 cells and at most 20, with developer debug slots capped at 20.
  - **Before:** the client used `min(20, bag ?? 8)`. It would have hidden cells the server allows for a bag with fewer than 8 cells, and it didn't cap debug slots.
  - **Server:** its behaviour is unchanged, exhaustively tested against the old formula. No live item is affected.
- **BUG-053: the chunk runtime never activated (#236).** A client built with the chunk runtime `on` now subscribes to the space-0 `space_admin_flag` row and follows the server's `chunkAuthority` switch. It uses the same parser as the server, which moved to the generator-free `@orchard/sim/chunk-authority-mode`. Server `off` rolls the client back to `off`. Builds with the chunk runtime `off` (production) don't subscribe and are unchanged.
- **BUG-055: chunk collision and map records never served (#237).** The connection's authority gate no longer turns the controller's "no gate" (`null`) into `not_on`. With a matching publication in `on`, collision and map records now serve from chunks.
- Workspace 0.71.2.

## World 0.30.1 — Admin respawn honours resource placements (BUG-052)

- **BUG-052 (#232).** The admin resource respawn inserted each resource at its generated tile and ignored the map's resource placements. Admin respawn and reconcile now share one helper, `placedLiveIslandResources`, so a respawned resource lands exactly where reconcile would place it. The respawn area also matches resources by that tile. Reconcile itself is unchanged, and the live map has no placements today, so no production resources move.
- Workspace 0.71.1.

## World 0.30.0 — Static world S3c: resource placements and generation from chunk records

- **S3c (#230).** Resource reconcile and the admin respawn now take resource placements and the generated resource set from the runtime the dispatcher selects, through a new `generatedResources()`:
  - **Off (production):** the compiled runtime runs the same generator call as before, so writes are unchanged.
  - **On:** the resources are rebuilt from the `authority.resource` chunk records.
- **Fails closed:**
  - Chunk assembly checks the resource records and placements against the digests in the manifest. Any mismatch marks the runtime incomplete, so it is never served and never used to delete rows.
  - Chunk publications now carry a generator stamp (world seed and `SURVIVAL_WORLD_VERSION`). A publication with a missing or different stamp is stale (`stale_generator`) and falls back to compiled, so a world-version bump can't reconcile from records an old generator made.
  - The shadow compare now covers the generated resource list.
- **Also:** the hearth stash and hearth harvest resolve the runtime once per call.
- **Readiness:** static-world readiness goes to 2 for `server.whole-map-compile` and 1 for `server.generated-resources`.
- No schema change. Workspace 0.71.0.

## World 0.29.0 / Sim 0.33.4 — Static world S3b: static document consumers through the chunk dispatcher

- **S3b (#225).** Four more server reads of the map now use the runtime the dispatcher selects:
  - the hearth supply cache;
  - the object-growth biome;
  - generated-resource suppression;
  - the town streetlamp plans.

  With chunk authority `off` (production), they get the compiled runtime's own values, so behaviour is unchanged. `shadow` compares every one of them, including the biome at every cell. `on` serves them from the published chunks.
- **Performance:** streetlamp ticks, hearth respawn probes and tool swings resolve one runtime instead of one compiled lookup per site.
- **Sim:** `mapStreetlampPlans` accepts any document shape with `objects` and `prefabs`.
- **Readiness:** static-world `server.whole-map-compile` readiness goes from 7 to 3.
- **Nightly parity:** a new nightly parity file pins the generated resources (5,981, with a digest) and the production map's `authority.resource` records ahead of S3c.
- No schema change. Workspace 0.70.0.

## Client 0.48.4 / UI 0.50.0 / Studio 0.16.14 — Item slot S3: held stack and drag feedback in the kit

- **Item slot S3 (#226).** The kit draws the held stack and the drag feedback the owner approved; the host's own painters are deleted:
  - **Pack cross:** shown over a slot that refuses the held item.
  - **Dimmed refusers:** slots that can't take the held item fade while a stack is held.
  - **Refused-drop flash:** two frames of 150 ms each, shown on a local refusal and when the server rejects a drop or spread.
  - **Spread corners:** kit slots draw them.
- **Same rule as the server.** Refusal uses the same rule as the server, so a swap onto an occupied slot is never shown as refused.
- **Performance.** Drop checks are cached per held item and per slot, so idle frames re-check nothing. Slot lookup is O(1).
- Workspace 0.69.0.

## World 0.28.0 — Static world S3a: server combat policy through the chunk dispatcher

- **S3a (#220).** Every server read of the combat-region policy now goes through `liveIslandCombatPolicy(ctx)`: hearth harvest and installation, the ferry, encounter activation, outdoor enemy damage, the hazard knockout, and projectiles, outdoor encounters and resource respawns in `stepWorld`.
  - With chunk authority `off` (production), it returns the compiled runtime's own policy object, so behaviour is unchanged.
  - `shadow` also compares declared regions and the region at every tile centre.
  - `on` serves the policy built from the published chunks.
- The tick reuses the topside runtime that the collision stage already resolved. Resource respawns no longer compile once per depleted site.
- Static-world readiness: `server.whole-map-compile` goes from 15 to 7.
- New nightly parity file `world-chunk-combat-policy-parity.test.ts` pins the production Hearth regions (digest and tile counts) for v1 and v2 blobs.
- No schema change. Workspace 0.68.0.

## Client 0.48.3 / UI 0.49.0 / Studio 0.16.13 — Item slot S2: one slot controller; equipment rules match the server (BUG-050)

- **Item slot S2 (#222).** The inventory's drag, click, spread and quick-move handling moved out of the game host into the kit as `UiSlotController`. Behaviour is the same, except:
  - **Shift** held at pointer-down now quick-moves even if it is released before pointer-up, unless the press turned into a spread, which then commits as before.
  - **A double-click** also counts when the second press starts within 500 ms of the first click and is a quick, still click.
- **BUG-050: equipment slots accepted any item on the client (#222).** The client checks each slot with the same rule the server applies: equipment slots use the equipment restrictions, entity panes use their frame rules, and the player's own panes have none.
- The inventory window footer's hotbar shows the selected slot.
- Workspace 0.67.0.

## Client 0.48.2 / UI 0.48.0 / Sim 0.33.3 / World 0.27.2 / Studio 0.16.12 — Item slot S1 states; admins can switch chunk authority

- **Item slot component S1 (#219).** Frames now pass their slot rules, take-only flags and placeholders to each slot. The slot paints the states the owner approved on 2026-09-27:
  - **Disabled:** the pack's grey face, with the item at 50% and its count still shown.
  - **Locked:** the grey face with a red blocked mark. Hovering a locked slot shows red corners.
  - **Placeholders:** station and paper-doll slots show a flat silhouette of what goes in them while they are empty.
  - **Cooldown:** a draining shade over the icon, reserved for later use.
  - Slot rules are checked by the same function the server uses. Drag feedback comes in S2 and S3.
- **Chunk authority for admins (#218).** `setChunkAuthority` and `auditChunkAuthority` now accept an owner or an admin, the same gate as map, content and chunk publishing, so the dev account can run static-world activation. Moderators and players are still refused. No schema change.
- Workspace 0.66.0.

## Client 0.48.1 / UI 0.47.1 / Sim 0.33.2 / World 0.27.1 / Studio 0.16.11 / Tools 0.24.5 — Bug fixes: toasts, slot rules, take-only slots, prompt clipping

- **BUG-043: long toasts are cut off at 42 characters (#214).**
  - The whole message now shows: long toasts word-wrap onto two balanced lines, and short toasts are unchanged.
  - A toast longer than two lines ends in "..." after a whole word.
  - It also fixes a clipped second line on 320-wide screens.
- **BUG-045: crafting fill takes ingredients from read-only hotbar slots (#211).** "Place in grid" never takes ingredients from take-only slots. Taking items out of station outputs still works.
- **BUG-046: hearth stash and chests ignore frame slot rules on the server (#212).** The server now applies the frame's slot rules (allow, required types, deny) when items are put into the hearth stash and legacy chests. Stored items that break a rule can still be taken out.
- **BUG-047: frame rules on the player's own panes are client-only (#213).** A slot rule on a pane bound to the player's own containers is an error for newly authored or edited content, and only a warning for content already published. Restores and unchanged rows are never refused.
- **BUG-048: merchant sale takes from take-only slots (#215).** Sales skip take-only carried slots, and a sale that can't be covered otherwise fails cleanly.
- **BUG-049: a prompt label with a glyph clips wrapped lines (#216).**
  - **Fix:** kit rows now measure children at the width they are actually given, which fixes the clipped gateway error notice.
  - **Speed:** a second measurement cache slot keeps layout faster than before overall.
- Workspace 0.65.0.

## World 0.27.0 / World bindings 0.19.0 / Sim 0.33.1 — Static world S2: chunk authority switch, server dual-read, audit (migration release)

**Schema-only migration release (new reducer and procedure; no table changes).** Chunk authority stays `off`, so gameplay is unchanged.

- **S2a (#162).** The owner-only `setChunkAuthority({ mode: off | shadow | on })` reducer stores the switch in `space_admin_flag`, which clients can read. It writes an audit entry, and the undo guard keeps the owner's setting.
- **S2b (#174).** `liveIslandCollisionRuntime(ctx)` serves collision by mode:
  - `off`: the compiled runtime, exactly as today;
  - `shadow`: compiled stays authoritative, with bounded comparisons against the chunk runtime;
  - `on`: collision is served from the published chunks.

  It falls back to compiled on stale, incomplete, missing or policy-mismatched chunks.
- **S2c (#186).**
  - **Audit:** the owner-only `auditChunkAuthority` procedure takes a snapshot in a short transaction, then compares outside it, so ticks keep running.
  - **Soak and parity gate:** the local soak harness and the live-row parity gate.
  - **Error codes:** `stageWorldChunkBlob` / `publishWorldChunkShadow` now report their `chunk_*` refusal codes to the client, instead of "fatal error".
- Workspace 0.64.0.

## Client 0.48.0 / UI 0.47.0 / Engine 0.29.2 / Assets 0.24.0 / Studio 0.16.10 — Slot icon position B and eight new item icons

The owner approved both on 2026-09-26 (wiki Roadmap/Item Slot Component, "Owner decisions 2026-09-26").

- **Slot icon position B (#208).** In every item slot, the icon sits 1px higher (6px down instead of 7), and the wear bar and stack count move up 1px to match. The slot stays 28×31. The kit slot, HUD hotbar, character doll and the older game UI painters all move together.
- **Eight new 16×16 item icons (#208).**
  - **The icons:** apple, cherries, peach, pear, arrow, pebble, emberglass and guardian seal replace the small ground-drop art that was used in slots. They are project-drawn in the pack palette, with sources in `art/custom/small-item-icons/`.
  - **Content R22:** eight `icon.asset` upserts.
  - **Ground drops:** apple, pear, peach, cherry, pebble and arrow keep their small ground-drop sprites. Emberglass and guardian seal drop as their new icons.
- Also deploys item slot component S0 and slot deny lists (#206, merged via #207; see Client 0.47.2).
- Workspace 0.63.0.

## Client 0.47.2 / UI 0.46.0 / Sim 0.33.0 / World 0.26.10 / Studio 0.16.9 — Item slot component S0 and slot deny lists

No visual change, no database schema change and no content change (the item slot plan is on the wiki at Roadmap/Item Slot Component).

- **Item slot component S0 (#206).** This is groundwork for the owner's rule that one kit slot is the only thing that shows or handles items.
  - **Opaque art:** the `UiSlotArt` resolver means surfaces can pass item art to a slot but can't draw it.
  - **Typed state:** slot props carry rules, state (enabled, locked, selected, pending), cooldown, drag and placeholders. Only today's looks are painted; the new states wait for owner PNG approval.
  - **Shared rules:** the slot's accept/refuse check calls the same `slotAcceptsItem` as the server.
  - **Boundary test:** a test with an allowlist counted per site (19 files, each mapped to its migration step), which can only shrink.
  - **Wording:** a refused slot says "THAT ITEM DOESN'T GO IN THAT SLOT".
- **Slot deny lists (owner requirement).**
  - **New fields:** frame slot restrictions gain `rejectedItems` and `rejectedTags`. They are enforced by the shared sim rule on every server path, and a deny always wins.
  - **Studio:** the frame editor shows both fields.
  - **Validation:** an unknown tag in a slot rule is a validation warning, never an error.
- Workspace 0.62.0.

## Client 0.47.1 / UI 0.45.1 — Window sections top-align (item 8); chat on the hunger strip

- **Item 8 (#202, owner-approved 2026-09-26, including station windows).** Side-by-side window sections share a top edge: EQUIPMENT lines up with BACKPACK, and station panels (furnace, barrel, cooking, press, fermentation, crafting) start level with BACKPACK.
- **Chat in the narrow keyboard HUD (#203).** Below 480 px logical width, the chat stands on the hunger strip instead of floating 37 px above it, so it shows more history lines. Touch play is unaffected.
- Workspace 0.61.1.

## Client 0.47.0 / UI 0.45.0 / Sim 0.32.1 / World 0.26.9 / Studio 0.16.8 — One slot look, caps in game windows, recipe placement clears the grid

The owner approved each change (wiki Roadmap/Game UI Redesign, "Owner decisions, 2026-09-25"). BoldBridge wrote the PRs, and SilverSquirrel finished them after review.

- **One item-slot look everywhere (#188, owner items 9, 6 and 7).**
  - **Slots:** every slot is drawn by the same kit slot as the HUD hotbar: a 16 px icon well, the stack count in dark ink with a light halo, a 3 px wear bar and hotkeys. Icons are no longer faded or over-scaled.
  - **Tooltip:** the inventory tooltip sits centred above the hovered slot. Details that don't fit above open below it, and never overlap the slot.
  - **Wear bars:** they use the live content registry, so published and Studio items get correct bars in the hotbar, character equipment and inventory menus.
- **Caps font in game windows and books (#189, owner item 10).**
  - **In caps:** labels, buttons, tabs and list rows inside game windows and books.
  - **As written:** dialogue (NPC text and the player's numbered replies) and wrapped paragraphs (hints, status, errors, tips). Search placeholders stay as rendered.
  - **Studio:** unchanged.
- **"Place in grid" clears the grid (#190, owner decision on the BUG-037 follow-up).**
  - **The rule:** placing a recipe moves grid items the recipe doesn't use back to the hotbar and backpack (merging first, then empty slots), in the same transaction. If they don't all fit, nothing moves, and the message is "NO ROOM TO CLEAR THE CRAFTING GRID". Cells already holding the right item are kept and topped up.
  - **Other fixes:** a crafting mismatch reads "THE GRID DOESN'T MATCH THE RECIPE". Only the latest placement can roll back the selection, and closing or dismissing the window retires in-flight placements.
  - **Tests:** a seeded 2,000-case property test checks that no items are duplicated or lost.
- Workspace 0.61.0.

## Client 0.46.1 / Engine 0.29.1 / Sim 0.32.0 / World 0.26.8 — Compact chunk obstacle tables (BUG-044); ships S7a

No gameplay, schema or content change. The chunk runtime stays `off`, and no chunk heads are published.

- **BUG-044: production chunk blobs exceed the 1 MiB runtime cap (#199).**
  - **Cause:** the production map's 5,104 prefab collision sub-cell obstacles were written as JSON records three times per chunk, so chunk (2,6) came to 2.9 MB.
  - **New format:** chunks now use `authoritySchema: 2` with a per-chunk `obstacleTable`. Each box and source id is stored once, delta-coded, and the lists are index rows. The decoder expands the table back into exactly the same records.
  - **Result on production:** the largest blob drops from 2.9 MB to 556 KB, and decode time drops from 14 to 3.3 ms, within the 4 ms budget.
  - **Checks:** parity with the server oracle is exact.
  - **Hardening:**
    - a 65,536-row limit is checked before any record is built;
    - out-of-range coordinates fall back to JSON records;
    - an unknown future `authoritySchema` is tolerated by consumers, which fall back;
    - a nightly density regression test asserts every blob is 1 MiB or less.
  - **Compatibility:** v2 is the materializer default, and builds before this one reject v2. Nothing publishes chunks until S5c.
- **S7a chunk round trip (#198, merged earlier via #200):** first deployment. See Sim 0.31.0 below.
- Workspace 0.60.0.

## Sim 0.31.0 — Static world S7a: chunk round trip (option off)

No gameplay, server, schema, content or published-byte change.

- **S7a round trip (#198).** `@orchard/sim/world-chunk-document` rebuilds the live map document losslessly from the chunks plus the manifest, with no generator.
  - **Extension:** it relies on a new additive `documentSchema: 1` chunk extension:
    - per chunk, palette-encoded authored cells plus the sparse generated base biomes;
    - in the manifest, the document fields, key-order variants, the FNV semantic hash and a full-text SHA-256.
  - **Off by default:** the materializer option `includeAuthoredDocument` (`--authored-document`) is off, so published chunk bytes are unchanged.
  - **Decoders:** decoders ignore unknown `documentSchema` versions; only the rebuild requires version 1.
  - **Idempotence:** recompiling the rebuilt document over the baked chunk base reproduces every channel without the generator, so schema 2 does not need pre-overlay base channels.
- Workspace 0.59.0.

## Client 0.46.0 / Engine 0.29.0 / Sim 0.30.1 — Static world S4e: map drawing from chunk records (dormant)

The chunk runtime stays `off` in production. No server, schema or content change.

- **S4e wiring (#196).**
  - **Chunk records:** in `on`, decorations, map objects, lights, light occluders, the supply cache, ferry regions, pond ties and farm soil come from the served chunk window's records. The new `engine/src/chunk-map-records.ts` builds them, and `client/src/topside-map-records.ts` is the one switch point.
  - **One source:** records serve only with that window's chunk collision. If the records fail, the whole window falls back to legacy, so drawing and collision always share a source.
  - **Staging:** records and the decoration caster pass are two new S4f stages. Staged p95 is 3.8–4.5 ms, and serving frames about 0.2 ms.
  - **Parity:** 181 of 181 views match the document path on the bootstrap and authored fixtures, including edge coverage against the whole document and committed negative controls.
  - **Unchanged:** `off` and `shadow` are byte-identical (pinned before the change).
  - **Reach check:** the largest prefab plus light reach must fit the 32-tile window margin. It is checked at build time and at publish time (`materializeWorldChunksFromRows`, used by the S5b pipeline).
- Workspace 0.58.0.

## Client 0.45.1 / Engine 0.28.0 / Sim 0.30.0 / World 0.26.7 / Studio 0.16.7 / Tools 0.24.4 — Compact collision planes; chunk publish pipeline (off)

No gameplay change, no schema change, and no content change. The chunk runtime stays `off` in production.

- **Compact collision planes (#193).**
  - **Planes converted:** per-cell flag planes are `Uint8Array` (0/1) instead of `boolean[]`. That covers `CollisionMap.blocked` and `horseJumpableTerrain`; `TerrainArray.blocked`, `horseJumpableTerrain` and `residenceEnvelopeBlocked`; the compiled map, rogue room and hearth lobby `blocked`; and the traversal admission and projectile planes.
  - **New helper module:** `@orchard/sim/cell-flags`.
  - **Reads:** they test for non-zero, with the same out-of-range defaults.
  - **Unchanged outputs:** goldens, parity and all 169 chunk heads are byte-identical.
  - **Memory:** a chunk window's data drops from about 10.8 to 4.0 MiB, and the staging peak from 28–31 to 16–18 MiB, under the 24 MiB budget. This meets a condition before `on`.
  - **Speed:** server collision build and tick costs are within ±2%, and precomputed collision decodes about twice as fast.
- **Static world S5b: chunk publish pipeline (#194, off by default).**
  - **Commands:** `npm run world:chunks:publish -- plan|publish|check` materialises chunks from the live map and content rows, installs them content-addressed into `ORCHARD_WORLD_CHUNK_DIR`, verifies them over the public origin, stages the blobs and CAS-publishes the heads.
  - **Dry run is the default.** `publish` needs `WORLD_CHUNKS_PUBLISH_CONFIRM=publish:<manifest>:<registry content hash>:<db>`. Stale heads exit 3, errors exit 1, and a report is always written, with tokens redacted.
  - **Release hook:** `world:release:routine` gains an optional hook, `WORLD_RELEASE_CHUNKS=off|check|publish` (default `off`), which runs after the web restart and never rolls back a deployment.
- Workspace 0.57.0.

## Client 0.45.0 / Engine 0.27.0 / Sim 0.29.1 / UI 0.44.3 / Studio 0.16.6 — No flicker between our pages; static world S4f (dormant)

- **No flicker between our own pages (#185, GrayOx, owner item 5).**
  - **Save:** before the game navigates between its own pages (sign-in launch, entering the world, quit to title), it saves a downscaled snapshot of the current frame (WebP, or JPEG on Safari; capped in size, 15 s lifetime, used once).
  - **Paint:** a small boot script paints that snapshot on the next page until the loading screen takes over. It never paints over gameplay.
  - **Scope:** no handoff on sign-out or the Keycloak hop.
  - **Result:** the bare island no longer flashes on each step.
- **Static world S4f, dormant (#191).** Production still refuses the chunk runtime's `on` mode, and there is no server or schema change.
  - **Window moves:** in `on`, the next chunk window is prepared ahead of the view, one stage per frame (chunks, window, collision, light, traversal), then served in one step. Light preparation reuses unchanged tiles. Staged frames measure 4.5–4.7 ms p95, meeting the 8 ms gate, and every served window equals a synchronous build.
  - **Spawn readiness:** a new "MAPPING THE SHORE" loading stage. In `on`, movement waits until the player's chunk and its ring are in the served window. There is a light "ARRIVING" note on topside travel, and failed chunks never block.
  - **Loading order:** chunks load nearest first. The first revision serves once the spawn ring is resident. Atlas packs load only with `?atlasPacks=1`.
  - **Memory:** a regression test holds live windows to 3 or fewer.
  - **Sim:** the traversal difference list is computed on first read; the server shares this code and results are identical.
  - **Unchanged:** `off` and `shadow` behave as before.
  - **Before `on`:** see the wiki Roadmap/Static World Conversion, "Conditions before `on`". In particular, the `Uint8Array` blocked planes are needed for the memory peak.
- Workspace 0.56.0.

## Client 0.44.0 / Engine 0.26.0 / Sim 0.29.0 / UI 0.44.2 / World 0.26.6 / Studio 0.16.5 — Static world S6a and S4d (dormant)

**Nothing is activated.** Production builds still refuse the chunk runtime's `on` mode, the server's chunk authority is `off`, and there is no schema or content change.

- **S6a, module split (#169, no behaviour change).**
  - Generator-free sim leaf modules and `@orchard/sim/<module>` subpath exports. For example, `SURVIVAL_BIOMES` no longer lives in `survival-world.ts`.
  - Non-island generation moves to `engine/src/space-terrain.ts`, and `TerrainArray` and the sampling helpers move to `terrain-array.ts` and `terrain-sampling.ts`.
  - The client and UI import from subpaths. Subpath identity and generator-free boundary tests guard the split.
- **S4d, client chunk-native collision (#184).**
  - **Collision from chunks:** in `on`, topside collision is built from the resident chunk window's authority channels and records, using the same composition the server uses. A single `@orchard/sim/chunk-collision` builder serves both the client and the S1b server assembler.
  - **Origin-aware lookups:** collision maps can carry a window origin. Movement, projectiles, tile targeting and the hearth helpers read through one bounds-checked helper, and whole maps behave exactly as before.
  - **Fallbacks:** the client falls back to legacy collision under the same conditions as the server's dispatcher: stale content or map, a superseded revision, incomplete authority, missing ground fields, a traversal policy mismatch, and the size and base guards.
  - **Parity:** 921,600 cells and 47,432 movement samples per fixture match the server composition.
  - **Faster traversal admission:** `mediumTraversalCollision` now resolves admission once per medium (a 320² admission drops from about 26 ms to 1 ms). The results are identical, and the server shares this path.
  - **Before `on`:** the window-move rebuild must reach 8 ms p95; it is 24–27 ms today. This is a hard gate, S4f.
- Workspace 0.55.0.

## Client 0.43.0 / Engine 0.25.0 / UI 0.44.1 / World 0.26.5 / Studio 0.16.4 — Static world S4c (dormant) and owner bug fixes

- **Rejected swings cost a miss (#177, BUG-042).** A swing whose only contacts resist the tool (a Wooden Pickaxe on a gold vein, a depleted node) now pays the empty-swing vigour charge and doesn't wear the tool, the same as swinging at air. `tool_whiffs` and `tool_uses` count the same way. The Tool Whiffs statistic description says so (Assets 0.23.3, a content upsert).
- **Returning to the tab keeps the world on screen (#178, BUG-040).** A brief re-sync after alt-tabbing no longer shows the full loading screen. The last world frame stays, and RECONNECTING appears only if the gap lasts longer than 1.5 s. Explicit recovery states show at once, as before.
- **Reticles ignore world lighting (#179, owner item 2).** Tile reticles, the selected-entity marker, the aim guide and debug overlays draw after the lighting composite, so night no longer dims them. World sprites are lit as before.
- **Book art without seams (#180, owner item 1).** Book frame patches snap to whole device pixels, which removes the hairlines at 125% and 150% display scaling.
- **Wrapping rows measure at their content width (#181, BUG-036).** Fitted windows around a centred wrapping row, such as crafting on a phone, no longer grow to the viewport.
- **Refused recipe placement is reported (#182, BUG-037).** Placing a recipe into a grid holding other items says "CLEAR THE CRAFTING GRID FIRST" every time, and the selection rolls back.
- **Static world S4c, render window (#175, dormant).** With the chunk runtime `on`, topside terrain renders from a bounded window of at most 5×5 chunks, pinned from the camera, through the new `client/src/world-source.ts`. `GroundChunkCache.invalidateRegion` redraws only changed tiles. Terrain helpers are origin-aware. `off` and `shadow` render exactly as today, and production builds still refuse `on`. There is no server or schema change. Draw lists match at all 169 chunk centres, and the p95 rebuild is 3.18 ms.
- Workspace 0.54.0. The stored schema is unchanged.

## Client 0.42.0 / UI 0.44.0 / Studio 0.16.3 — Owner UI feedback: scrollbars, mining feedback, hotbar tooltip

The owner approved each change from rendered PNGs (wiki `Roadmap/Game UI Redesign`).

- **Proportional scrollbars (#170, BoldBridge).** Scrollbars in the game and Cellar Studio share one style: a brown rail with an orange thumb sized to the visible content, at least 12 px.
- **Mining feedback (#171, BoldBridge).**
  - A vein shakes on every successful hit.
  - A tool that can't work a vein glances off with a dull clink and a spark. It shows no text and only glances when no hit landed. It uses the server's reach, elevation and line-of-sight rules.
  - The vein hover card shows the pickaxe tier needed.
  - Negative toasts are trimmed: "SWING", "TOOL IS NOT READY", "PROSPECTOR REVEALS YIELD ODDS", the tree regrowing and growing prompts, and "NO X USE ACTION YET". Error messages remain only for deliberate actions, in real words. The anvil still says "SELECT A DAMAGED TOOL".
- **Hotbar tooltip (#172, BoldBridge).** The item name shows in capitals, centred above the hovered or focused slot, and resizes for each item.
- **Gear catalogue (#173, GrayOx).** The generated wiki table never writes an empty cell.
- Also ships the dormant static-world waves 1 and 2 (entries below). Workspace 0.53.0, Assets 0.23.2 (new `tool_clink` sound) and Tools 0.24.3. The stored schema is unchanged.

## Client 0.41.3 / World 0.26.4 / Sim 0.28.1 — Static world wave 2 (dormant)

**Nothing is activated.** Production builds refuse the chunk runtime's `on` mode, and no server path reads chunks yet.

- **S1b, chunk runtime assembler (#167).** A new pure `packages/world/src/content/chunk-authority-runtime.ts` builds the server's live-island runtime from chunk authority data: collision, combat policy, suppressions, base obstacles and a static view.
  - It matches the compiled runtime exactly on the bootstrap and authored fixtures, including live base obstacles through the real server composition.
  - Missing or corrupt chunks come out void and solid, and are reported.
  - Chunk decoding now hashes each blob once, so a 169-chunk rebuild takes about 170–230 ms instead of about 300 ms. All integrity checks are unchanged.
- **S4a, client chunk runtime core (#166).** The runtime mode can now be `off`, `shadow` or `on`.
  - `on` needs a committed activation release that matches the build environment. Preview builds go to `dist-chunk-preview`, and the production validators reject an unapproved `on` artifact.
  - The new `chunk-runtime-controller` follows the server's authority (`off` is the rollback), swaps revisions in one step, and shows stale heads as a status rather than a lock-out.
  - The IndexedDB cache moves to v2, with separate metadata, cursor eviction (256 entries / 64 MiB) and per-space pruning.
  - Two new readiness probes.
- Workspace 0.52.0. The stored schema is unchanged.

## Client 0.41.2 / Studio 0.16.2 / World 0.26.3 / Sim 0.28.0 — Static world wave 1 (dormant)

These are the groundwork steps of the static-world conversion (wiki `Roadmap/Static World Conversion`, SW-D1..D3). **Nothing is activated**: the chunk runtime stays off, and no chunk heads or blobs are published.

- **S1a, chunk authority channels (#163).** World chunks gain an additive `authoritySchema: 1` extension. Existing schema-1 decoders ignore it, and a frozen copy of the deployed decoder proves that. The extension carries the server's full static collision:
  - ground and water collision, elevations, terrain planes, horse-jump and combat regions;
  - ordered base and authored obstacle records, transitions, walkable tiles and suppressed obstacle keys;
  - complete resource records anchored at their effective tile, and non-generated placements.

  Parity against a fuller server oracle covers every cell of all 169 chunks. A drift guard pins the server code the oracle mirrors. The waterfall cells are boat-enterable (SW-D1), and the water horse-jump mask is dropped.
- **S4b, terrain indexing (#161).** One `terrainIndexAt` / `terrainContains` helper replaces hand-written terrain indexing, and `TerrainArray` gains an optional origin. Output is byte-identical, pinned by goldens recorded on the previous code.
- **S4e, map-object presentation split (#164).** Object drawing, lights, occluders and asset readiness move to `map-object-presentation.ts`, which takes plain records. It is fed through unchanged adapters, and a golden is recorded on the previous code. Generator-free sim leaf modules come with new subpath exports.
- **S5a, chunk serving (#160).** `/world/<space>/<hash>.bin` is served from `ORCHARD_WORLD_CHUNK_DIR` with strict paths, precompressed br/gzip, immutable caching, per-encoding ETags and real 404s. It is inactive until configured. The client static validator gains an opt-in chunk check.
- Workspace 0.51.0, Engine 0.24.3 and Tools 0.24.2. The stored schema is unchanged. The world module rebuilds with the extended chunk codec.

## Client 0.41.1 / UI 0.43.1 / Studio 0.16.1 — Classic HUD restore

- **Owner-approved HUD restore (PR #159, BoldBridge).** Each change was approved from kit-rendered PNGs.
  - **HUD layout:**
    - M, B, C and the main hand are round buttons anchored bottom-left.
    - On touch screens the thumb stick or button bank rests above them. The buttons are raised and bevelled, and the stick has a thumb knob.
    - The layout is the classic one, with the purse bottom-right and a two-row hotbar on narrow screens.
    - The purse never truncates.
  - **Target frame:** the classic 72×29 frame, with the name just above it and no clear button. The player frame matches.
  - **Zone name:** shown on the classic flat location banner, and never clipped.
  - **Classic looks restored:**
    - the quest tracker as yellow outlined text with the chevron on the left;
    - white-on-black nameplates with an inline [offline];
    - the parchment hover card, with the crop timer only;
    - the /say and /yell speech bubbles;
    - the settings window, in capitals.
  - **Unchanged:** behaviour, commands and the BUG-027/029/034/038 fixes. Content and world are unchanged.

## Client 0.41.0 / UI 0.43.0 / Studio 0.16.0 / World 0.26.2 — Game UI redesign and recipe recosting

- **Game UI redesign (UI-D1, PRs #148–#156 by BoldBridge).** Every in-game surface is rebuilt to owner-approved kit-rendered designs (`Roadmap/Game UI Redesign` on the wiki). The redesign is presentation-level: authoritative command paths, pointer custody and the BUG-017..029 fixes are unchanged.
  - Foundations: wood-and-parchment chrome with ribbon headings in the top board, a wooden close button, slot selectors and silhouettes, dark auto-sized item and hint tooltips, filled fields, and a slider fill fix.
  - Windows fitted to their content: inventory, chest, the processing stations, and crafting with a separate recipe book. Shift-click moves stacks between containers.
  - The HUD, with the quest tracker as outlined text on the world, the minimap frame, touch discs and pad, and the chat plaque.
  - The player book (Character, Skills, Quests, Records) and the Help book.
  - Dialogue, the merchant, and player trade.
  - The game menu and vertical-tab settings.
  - The title flow, name prompt, the update, delve and trader dialogs, the build palette, and online players.
  - Dark notices, nameplates, the hover card and the chat panel.
  - All of it scales to phone layouts.
  - Review fixes: touch sort for the barrel, and visible reasons for locked recipes. The dodge disc shows its real key (R). Desktop keyboard players get the approved one-row HUD. The game menu has a Character entry, arrow keys work in settings and the shop, and prices drop zero denominations. The redesign art's licensed Kenmi derivation is stated.
  - Faded chat history lets world clicks through (BUG-038). Hover still reveals it (BUG-034).
- **Recipe recosting (Craft-D2, PR #152 by GrayOx).**
  - Buildings are costed by footprint; the barn is built from a coop item.
  - Components: a timber frame takes 4.5 wood, and a stone foundation 6 stone.
  - Stations are re-priced: the spit, the stone-ring fire, the anvil recipe, and the barrel with nails.
  - Furniture now uses glass, brick and beeswax.
  - Stone costs 4 pebbles.
  - The bronze bar is worth more than copper.
  - Coal becomes a furnace fuel.
  - No crafted output sells for more than its inputs.
- **Versions.** Workspace 0.50.0, Assets 0.23.0, Tools 0.24.1 and Engine 0.24.2 reconcile the combined source. The stored schema is unchanged. The world module rebuilds with the recosted bootstrap pack.

## Client 0.40.5 / Studio 0.15.5 / World 0.26.1 — Materials foundation

- Add 47 crafting materials with icon art, even before they have a source (Craft-D2, Prog-D1, PR #147). The groups are hides and textiles, metals and metalwork, building materials, magic, cut gems, gem dusts and essences. There are 23 shaped workbench and anvil recipes and 4 single-input furnace and barrel processes. For example: sand to glass pane, clay to brick, copper plus tin to bronze, and raw hide to leather.
  - Items with no source yet are recorded in the `crafting_material_pending_source` inert group.
  - No recipe sells for more than its inputs.
  - The furnace's shared smelt time stays at 6000 ticks.
- Import 29 `icon_craft_*` icons from the licensed Kenmi and Clockwork Raven sheets. The source is hash-pinned, and a guard rejects any crop that is pixel-identical to an existing sprite.
- Fiber now shows a fiber icon instead of a bone (BUG-035).
- The content payload cap rises from 617 KiB to 1 MiB (Content-D1). The pack measures 651,943 bytes across 1,021 definitions.
- Workspace 0.49.0, Assets 0.22.0 and Tools 0.24.0 reconcile the combined source. The stored schema is unchanged. The world module rebuilds with the new bootstrap pack, and the content head gains the new definitions.

## Client 0.40.4 / UI 0.42.1 / Studio 0.15.4 / World 0.26.0 — Gear stat budgets and per-item gear foundation

- Equipment may grant the six attributes, maximum mana, health/mana/vigour regeneration and flat Health (Gear-D3, PR #136). Each rule is keyed by stat and layer with a per-item cap (content validation, which also sums an item's same-stat modifiers) and a separate loadout cap; the ten pre-existing rules keep one shared range and behave exactly as before. Placeholder caps await the owner's balance pass. Equipment tooltips show attribute points, regeneration per second and flat Health in their own units.
- Add the per-copy `ItemGear` record, deterministic item-level effect derivation, naming and sell value, and a `gear` content kind (Gear-D1/D2, PR #139). The rollout is reader-first: the committed pack carries no gear rows (`gear.json` is `[]`), so content, payload and older readers are unchanged; the 145-row catalogue is a test fixture. Instanced gear stacks never merge or split. No stored schema, grants or gear gameplay are activated.
- Workspace 0.48.0, Sim 0.27.0, Tools 0.23.1 and Assets 0.21.1 reconcile the combined source. Content R18 and stored schemas are unchanged; the world module is rebuilt with the new sim.

## Client 0.40.3 / UI 0.42.0 / Studio 0.15.3 — Reviewed rendering and UI foundations

- Render actor shadows at native pixel resolution with prepared sun-angle fades. Preserve receiver lighting, contact shadows and existing Canvas/WebGL boundaries.
- Add the authored dark tooltip frame, quality inks, item-tooltip and currency kit components, plus an offline gear rig/catalogue renderer. These additive exports do not replace production equipment tooltips or activate instanced gear gameplay.
- Add static-world readiness probes with strict arguments and validated build-audit envelopes. Report manual gates separately; D6 remains shadow and chunks remain off. Correct the diagnostic's client build command.
- Retain the reviewed passive-chat drawing/hit-area correction from Client0.40.2. Workspace0.47.0, Engine0.24.1, Assets0.21.0 and Tools0.23.0 reconcile the combined source. World0.25.0, contentR18 and stored schemas are unchanged by this batch. PR136/139 are excluded pending their separate integration.

## Client 0.40.2 / UI 0.41.2 / Studio 0.15.2 — Passive chat scrollbar

- Hide the closed chat history scrollbar and its thumb hit area together when history is not expanded. Preserve recent passive messages, stored history, draft, focus and scroll offset; show normal scroll controls on desktop hover or open input.
- Workspace0.46.5. Regression coverage exercises actual chat drawing and touch input. No world module, content, schema or inventory-command changes.
- The preceding coordinated release is now live from mergedfc1a7b7f: Game0.40.1, Studio0.15.1, world0.25.0/contentR18/hash3cc75c4a. Its older preparation headings below retain their historical status wording; current installation and rollback evidence are recorded in the wiki and local installed-release records.

## Workspace 0.46.4 — Accurate production guide recipes

- Read the guide's crafting costs, outputs and shaped patterns from the same reviewed content used by the game. Show the Greenhouse's five Timber Frames, two Iron Fittings and two Stone Foundations, plus component procurement patterns.
- Replace obsolete Build-control positioning instructions and label generated source/date honestly. The guide remains a separate documentation artifact; application versions and runtime behavior are unchanged.

## Workspace 0.46.3 — Licensed premium import verification (not yet deployed)

- Preserve the original21 premium imports and check all19 approved weapon/component imports against their exact committed manifest names. Retain pixel comparisons for every premium asset; no artwork or content changes.
- Correct the stale count that blocked the combined release check. Game0.40.1, Studio0.15.1 and world0.25.0 remain the proposed application versions.

## Workspace 0.46.2 — Studio staging after documentation retirement (not yet deployed)

- Allow guarded Studio staging from current reviewed source without the retired root UI reference directory. If legacy references are present, copy and fingerprint them with symlink and mutation checks intact.
- Preserve mandatory source trees, the UI-kit guard, locked dependencies and source-before/after equality. Game0.40.1, Studio0.15.1 and world0.25.0 remain the proposed application versions.

## Client 0.40.1 / UI 0.41.1 / Studio 0.15.1 — Compact chat keyboard clearance (not yet deployed)

- Keep the complete native chat editor and command suggestion row visible when compact touch controls and the software keyboard share a short viewport. Preserve active composition, completion, dismissal and command ownership.
- Workspace0.46.1. World0.25.0 and the reviewed content candidate remain unchanged; complete combined checks, CI and guarded publication remain required.

## Client 0.40.0 / World 0.25.0 — Approved crafting and basic stair content (not yet deployed)

- Add shaped crafting patterns, nine weapons and three structure components with reviewed weapon art. Preserve explicit selected-recipe priority where a shaped fiber rug also matches the shapeless string recipe.
- Apply approved balance/content updates: starter wooden bow damage12.5/durability180, iron sword damage16/buy500, crafted resale caps at material cost, and common Shorehand leather armour26 per set. No food/alchemy gameplay changes.
- Make the reviewed two-lane basic cliff stair transition available to Studio authoring. Keep existing authored terrain rules and all eight live island stair courses unchanged.
- Publish lifecycle bundle19 with157 handlers and947 bundled definitions; the next live content-head revision is determined by guarded compare-and-swap, not the lifecycle revision. Workspace0.46.0, Assets0.20.0, Sim0.26.0, Tools0.22.0. UI0.41.0/Studio0.15.0 and Engine0.24.0 retain the reviewed UI and terrain stack. Publication requires full-schema parity, reviewed content candidate, checked rollback, final CI and same-identity reconnect verification.

## Client 0.39.0 / UI 0.41.0 / Studio 0.15.0 — Shared contextual feedback (not yet deployed)

- Adopt shared nameplates, quest markers, combat feedback, fishing progress, public/private speech, contextual hints, notifications and skill notices. Preserve camera projection, recipient filtering, authoritative timing and permission checks; retire replaced production drawing and pointer paths together.
- Keep equipment inspection above inventory slots and damage above world hints. Scope notice actions to the current identity, connection and notice; preserve the K shortcut and authoritative expiry. Compact rejection messages take precedence when no readable notice space remains.
- Complete central adoption of all 33 migration surfaces, including shared touch actions in Studio's UI lab. Workspace0.45.0; final browser, combined CI and signed-in release acceptance remain gates. Engine0.24.0, Sim0.25.1 retain the merged terrain release.

## Client 0.38.1 / UI 0.40.1 — Responsive touch and HUD composition (not yet deployed)

- Fit touch controls beside the actual compact HUD and pinned quests so Block and the joystick remain reachable. Preserve hotbar slot authority, full status information through shared scrolling, saved placement preferences and single-primary HUD gesture policy.
- Fit full player/target status around touch capture areas in wide and portrait layouts; preserve non-touch geometry and saved preferences. Workspace0.44.1. BUG-029 browser acceptance and final combined checks remain required before publication.

## Client 0.38.0 / UI 0.40.0 — Shared touch controls (not yet deployed)

- Use the same five-action touch composition as Studio, preserving eight-way movement, deadzone, action timing, held block and independent pointer custody. Central retained capture owns all thumb-control tails while world pinch and hold gestures keep their existing authority.
- Keep all controls onscreen at compact sizes and maximum saved offset (BUG-027); preserve swap preferences and cancel stale movement/holds on resize, modal takeover or recovery. Retire legacy touch drawing and input together.
- Render the ordinary collision-height diagnostic in font_5x7. Workspace0.44.0.

## Client 0.37.0 / UI 0.39.0 — Shared online-player roster (not yet deployed)

- Adopt the shared roster with real identities, online/idle status, roles and owner permissions. Keep role cycling distinct from remove-and-kick and recheck current scope, role and authority before transport.
- Resolve touch scrolling before membership commands (BUG-026); retain scroll/focus on harmless updates, cancel stale gestures and preserve hold-Tab versus sticky HUD opening. Retire legacy roster drawing/input together. Workspace0.43.0.
- Fix BUG-028: preserve chat dismissal ownership before synchronous native blur, so the first outside click closes chat without also triggering a world action.

## Client 0.36.0 / UI 0.38.0 — Shared account and loading gateways (not yet deployed)

- Adopt the shared account composition and all three loading hosts with responsive safe-area bounds and font_5x7. Keep native name editing, profile validation, OIDC navigation and music under their existing authorities; cancel duplicate and stale commands while busy.
- Preserve the permanent startup canvas, one animation loop, loading-stage projection and accessible pre-asset status. Retire the account's legacy input and drawing together. Workspace 0.42.0 / Engine 0.24.0.

## Client 0.35.0 / UI 0.37.0 — Shared chat and native editing (not yet deployed)

- Adopt the shared chat composition with existing message/whisper commands, arrival-based fade, history, unread state, draggable position, suggestions and 240-character editor. Preserve drafts through deferred failures, touch keyboard transitions and harmless authority updates.
- Use the central native editing and retained pointer ownership for IME, clipboard and captured gesture completion. Keep desktop dismissal and touch continuity scoped to chat; retire its separate HTML input and legacy drawing/pointer path together. Workspace 0.41.0.

## Client 0.34.0 / UI 0.36.0 — Shared game HUD (not yet deployed)

- Adopt shared zone/minimap, hotbar/resources, target/effects compositions using existing inventory selection commands, actual registry art, equipped-watch authority and projected status timers.
- Preserve keyboard/pointer/touch and cancel stale gestures across target, connection or modal changes. Retire the replaced legacy drawing and hit paths together.
- Give default tracked quests compact space above target controls; temporarily collapse the map, let explicit map inspection hide quests, restore wide layout and preserve saved tracker anchors during resize. Match foreground paint and input ordering. Workspace 0.40.0.

## Client 0.33.0 / UI 0.35.0 — Shared Delve and update overlays (not yet deployed)

- Adopt shared Delve confirmation, current run rewards/status and update-ready compositions. Reward commands remain pending until authoritative state changes; rejection permits a scoped retry without fabricating currency or progression.
- Give update decisions their own highest input priority and synchronous service-worker readiness, even while rendering is paused. Preserve Later for the current availability interval, cancel superseded gestures and retire replaced production overlay input/drawing together. Workspace 0.39.0.

## Client 0.32.0 / UI 0.34.0 — Shared skill tree (not yet deployed)

- Adopt the shared skill graph, authored node art, details, track navigation and progression actions using subscribed ranks, requirements, equipment contributions and reset costs.
- Keep pan, zoom, selection and focus through harmless updates and resize. Cancel stale held actions when selection, authority or connection changes; retire legacy skill drawing and input together. Workspace 0.38.0.

## Client 0.29.1 / UI 0.31.1 — Touch slider intent (not yet deployed)

- Prevent vertical touch scrolling over audio or developer time sliders from sending a preference or world command before scroll intent is resolved (BUG-024). Intentional taps and horizontal drags retain their commands; desktop drag, keyboard and wheel controls are unchanged. Workspace 0.35.1.

## Client 0.31.0 / UI 0.33.0 — Shared dialogue and merchant windows (not yet deployed)

- Adopt the shared NPC dialogue and merchant compositions with authoritative offers, inventory capacity, currency and transaction results. Native filter editing uses the central text bridge.
- Preserve recipe exchanges, village orders and furniture inspection. Cancel stale held gestures when the session, selected cart or offer changes; fix pending transactions locking a reopened conversation (BUG-020).
- Retire replaced NPC drawing and input paths together. Workspace 0.37.0. Browser acceptance and final CI remain release gates.

## Client 0.30.1 / UI 0.32.1 — Readable compact statistics and table paging (not yet deployed)

- Keep horizontal table scrollbar hit areas below the pagination controls, so native center pointer/touch presses reach Next and Previous (BUG-025).
- Reclaim compact statistics frame padding to retain a complete readable row alongside its header and pager. Preserve table identity, sort, page, focus and saved browsing state through resizing. Workspace 0.36.1.

## Client 0.30.0 / UI 0.32.0 — Shared character and lifetime records (not yet deployed)

- Adopt the shared character and statistics windows with real appearance, equipment, authored attributes and bigint lifetime records. Preserve navigation, focus and responsive scrolling through the central input runtime.
- Fix BUG-022: follow authoritative appearance changes and roll rejected current previews back without allowing stale completions to overwrite newer intent. Keep equipment read-only and draw authoritative durability once.
- Retire legacy character/statistics drawing and pointer paths together. Workspace0.36.0.

## Client 0.29.0 / UI 0.31.0 — Shared game settings and developer menus (not yet deployed)

- Mount the shared game menu, all six settings pages, and current world/render developer controls through the central canvas input runtime.
- Preserve audio restore, touch placement, lighting quality/model, world scale, presentation cap, experimental backend, updates, fullscreen and administration callbacks. Cancel stale held actions on permission or availability changes.
- Use font_5x7 and scrollable bounded layouts; retire production legacy menu drawing and hits together. Workspace0.35.0.

## Client 0.28.1 / UI 0.30.1 — Quest window bounds (not yet deployed)

- Fix BUG-023: the production quest window uses host-owned responsive bounds. Remove its manual resize handles so edge drags cannot push Track/Drop outside compact viewports; lab resizing remains explicitly available. Workspace0.34.1.

## Client 0.28.0 / UI 0.30.0 — Shared quests and guide (not yet deployed)

- Render the production quest log and help guide with the shared kit, preserving real quest pin/drop callbacks, deep links, selection, reading navigation and parent close policies.
- Keep stable roots and focus across authoritative updates and resizing; retire old frame drawing and coordinate input together. Preserve captured-pointer cancellation, secondary-touch rejection and repeated activation guards.
- Use font_5x7 for ordinary chrome and quest text; book page headings retain their explicit long-form reading role. Workspace0.34.0.

## Client 0.27.1 / UI 0.29.1 — Nonmodal pointer ownership (not yet deployed)

- Honor single-pointer ownership within nonmodal palette controls while preserving fresh outside world gestures and independent scopes (BUG-021).
- Keep cancelled tails owned through release, clear retired ownership, and handle fresh presses after a missing release without sending a second command. Workspace0.33.1.

## Client 0.27.0 / UI 0.29.0 — Shared build palette (not yet deployed)

- Adopt the shared build palette using real furniture, construction, upgrade and residence models; preserve existing transport and authoritative rejection handling.
- Route pointer, touch, wheel and keyboard actions through the common retained runtime, including held-key deduplication and scope cancellation. Retire the legacy palette draw/input paths together.
- Preserve compact/wide layout, font_5x7 chrome and world input outside the palette. Workspace0.33.0.

## Client 0.26.0 / UI 0.28.0 — Shared processor windows (not yet deployed)

- Adopt the shared authored furnace, cooking, press and fermentation compositions through their actual content-window routes, retaining the existing inventory authority and slot restrictions.
- Preserve extraction-only outputs, furnace fuel, cooking batch actions and authoritative running/paused/settlement timing. Keep sorting on the backpack; processor output panes do not offer unsupported sorting.
- Forward authored process progress without creating client deadlines or granting outputs locally. Workspace 0.32.0; 11 of 33 surfaces are wired in combined source, with browser/final CI/live acceptance pending.

## Client 0.25.3 / Studio 0.14.3 — Full-height terrain stairs (deployed 2026-09-24)

- Draw stair flights continuously from the cliff rim through its visible wall to the ground contact row; restore the basic terrain family's matching two-lane brown-rim stair block.
- Studio permits new stairs only along a straight cliff edge with room beside the bank. Existing courses still load and report placement warnings; this release does not move live stairs or publish world, map or content changes.
- Rebuild wiki terrain plans from the same reviewed engine rules. Workspace 0.32.1, Engine 0.23.1, Sim 0.25.1; UI remains 0.27.2. The static release includes previously merged inventory/storage, trade, shared typography and pointer fixes through main 687373eb, but excludes pending UI PRs.

## Client 0.25.2 / UI 0.27.2 — Cancelled pointer ownership (not yet deployed)

### Workspace 0.32.0 / Engine 0.23.0 — Terrain plan recorder (PR113; source only)

- Expose the real game/Studio terrain draw plan to wiki tooling through a recording canvas, including projected walls, raised ground and stair courses.
- Add a browser bundle and matching atlas manifest so wiki tile layouts use the engine's rules. The optional engine canvas factory preserves default runtime behavior. No world, map or content publication.

- Fix BUG-019: a captured list row that disappears or moves during an update cannot pass its old release to a replacement row. Explicit scope/reconnect cancellation also suppresses the old pointer tail.
- Keep suppression per pointer until release, cancellation or a fresh press; retain valid scrollbar and touch-scroll ownership. Workspace 0.31.2.

## Client 0.25.1 / UI 0.27.1 — Trade keyboard hints (not yet deployed)

- Request numeric keyboards for all three trade money fields through the shared native editor bridge; ordinary fields reset the hint to text.
- Keep sanitization, bigint limits, IME/clipboard and single-command submission authoritative. Workspace0.31.1.

## Client 0.25.0 / UI 0.27.0 — Shared player trade (not yet deployed)

- Use the shared trade composition with live escrow, revision and wallet models; retain server authority and one command per gesture.
- Preserve exact bigint money, draft focus through ordinary updates, stale-revision rejection, touch ownership and reconnect draft reset. Remove the old trade renderer and three native input paths.
- Exclude inaccessible equipment/crafting/backpack slots from trade offers (BUG-018). The actual production wrapper is checked against a two-identity reducer harness.
- Workspace 0.31.0. Seven of 33 surfaces are wired in the combined source; browser, final CI and live acceptance remain pending.

## Client 0.24.0 / UI 0.26.0 — Shared inventory and storage windows (not yet deployed)

- Bind inventory, crafting, chest and barrel windows to the shared kit compositions while retaining the existing inventory authority, cursor prediction and command transport.
- Keep the crafting grid at 3×3, chest at 16 slots and barrel at 8. Search never renumbers slots; shared chest filtering, cursor-aware sort, restrictions and authoritative timing remain intact.
- Resolve touch scrolling before pickup, preserve one pointer owner across slots and background, and retain filter Escape/Enter behavior through resize and reconnect.
- Keep roster controls responsive above inventory and suppress repeated activation keys without affecting text editing.
- Workspace 0.30.0. Six of 33 surfaces are wired in the combined source; final checks and live acceptance remain pending in the [release ledger](https://wiki.orchard.dastari.net/Roadmap/UI%20UX%20Release%20Acceptance%202026-09-24).

## Client 0.23.0 / UI 0.25.0 — Retained name gate and quest tracker (not yet deployed)

- Use the shared kit's character-name gate and quest tracker in the game with real naming and pinned-quest models. Keep pending/error handling, required naming, focus, tracker collapse and saved position across resizing.
- Route retained input within the existing game canvas and frame loop, preserve native IME/clipboard, and cancel captured gestures without replaying releases through recovery or other overlays.
- Game 0.23.0 / UI 0.25.0. These are the first two production hosts in the [33-surface migration](https://wiki.orchard.dastari.net/Roadmap/UI%20UX%20Release%20Acceptance%202026-09-24); remaining hosts and live acceptance are pending.

## 0.28.1 — Touch inventory fix (not yet deployed)

- Fixed gradual vertical touch swipes picking up an inventory item before scrolling began. Horizontal dragging, taps, scroll boundaries and held-cursor interactions retain one command per gesture.
- Game 0.22.3 / UI 0.24.1. Regression and local reproduction tracked in [BUG-017](https://wiki.orchard.dastari.net/Bugs/BUG-017%20Inventory%20pickup%20can%20precede%20touch%20scroll%20ownership).

## 0.28.0 — UI release integration (not yet deployed)

- Preserve pointer type and modifiers, scope dispatch around remaining legacy surfaces, and admit concrete shared kit modules while excluding Studio and lab factories from game bundles.
- Add a game-only retained UI entry and shared input routing contract. Pointer ownership survives leaving a window, modal takeover cancels unfinished gestures, and world-origin releases cannot activate UI controls. Keyboard-opened panels can claim focus while unhandled keys still reach the game; covered hosts clear stale hover and tooltips.
- Add a two-identity trade authority harness covering escrow, revisions, rejection, full destinations and reconnect recovery; no production reducer behavior changes.
- UI 0.24.0. Production surface migration and deployment remain tracked in the [September 24 acceptance ledger](https://wiki.orchard.dastari.net/Roadmap/UI%20UX%20Release%20Acceptance%202026-09-24).

## Client 0.22.2 / UI 0.23.1 — 2026-09-24

- Version mutable atlas index requests by client build so returning players controlled by an older service worker load matching index/category metadata after deployment. Keep existing revision checks and immutable asset caching.

### Studio 0.14.2 — lamp presentation fix (not yet deployed)

- Draw a materialized town lamp once in Studio using its authoritative live state at the authored draft position. Preserve both records and use the verified published map binding for draft moves, picking and fallback behavior.
- Regression and local visual evidence: [BUG-010](https://wiki.orchard.dastari.net/Bugs/BUG-010%20Studio%20draws%20both%20copies%20of%20a%20streetlamp).

## 0.27.2 — 2026-09-23 — integrated runtime release

### Published and verified

- Publish merged `78665a40` through the guarded schema-only lane; content R17 / `0e741b0f`, 921 definitions, no deletions. Restored and production reconnect parity passed for one account across 42 durable tables.
- Preserve D6 shadow and chunk default-off behavior; food/alchemy delivery remains artwork groundwork.
- Record the corrected returning-client service-worker/atlas startup and successful browser acceptance in [the release record and handoff](https://wiki.orchard.dastari.net/History/Release%202026-09-23).
- Record authorized disk cleanup and a proposed current/previous verified-backup retention policy; no automated pruning introduced.

### Chunk runtime shadow phase

- Add owner-only CAS chunk shadow staging, additive regional heads and verified private collision blobs.
- Add bounded view/ring chunk loading, IndexedDB caching with connection teardown and revision-pinned diagnostic subscriptions behind a default-off flag.
- Add offline static bundle preparation compatible with existing eight-character content hashes and a generator retirement build gate; live terrain and movement remain unchanged.

### Food/alchemy P0 icons — assets 0.19.1, tools 0.21.2

- Add 205 reviewed exact native icons from owner-approved doc 63; retain 10 additional mapping defects in the manifest only, held for correction before import or gameplay use.
- Add reproducible imports, pixel parity tests and a 35-item missing-art manifest; no gameplay definitions or deployment.

### Food/alchemy core artwork — assets 0.19.2

- Add 18 reviewed bespoke 16×16 icons: seven fruit-specific must jugs and pomace baskets, wool, wing dust, raw game and roast game, following approved doc 63 §§3/8.
- Preserve the closed Orchard palette, (8,15) anchors, existing asset IDs and gameplay data; no source PNGs or generated atlases are committed.
- Record native-size, dark-background, silhouette and neighbor review evidence in [the core art handoff](https://wiki.orchard.dastari.net/Art/Sprites). Client asset publication precedes future gameplay references; no world publish is needed for this art-only change.

### Collection and apiary inventory art — assets 0.19.3

- Add eleven native-palette inventory icons from approved doc 63: six live specimens in ventilated jars, capture net, empty specimen jar, apiary frame, honeycomb and beeswax.
- Record native-size/neighbor review and integration mapping in [the art review](https://wiki.orchard.dastari.net/Art/Sprites). No gameplay data, world artwork or publication changes.
- Candidate version coordinated after food/alchemy P0 0.19.1 and core art 0.19.2; preserve the higher compatible asset version when integrating parallel PRs.

### Food and alchemy station artwork — assets 0.19.4

- Add eight native station/habitat sprites and seven inventory icons from doc 63, with stable state groups, anchors and four-frame working loops at 5 fps.
- Add reproducible contact sheets and complete state-filmstrip review via `scripts/render-food-alchemy-station-review.mjs` (station art contract on [Art/Sprites](https://wiki.orchard.dastari.net/Art/Sprites)); existing station art and content definitions are unchanged.
- Asset-only preparation: no world publication, deployment or gameplay activation.

### Food/alchemy semantic artwork — assets 0.19.5

- Add nine reviewed native 16×16 replacements for held butter, curd, sugar, salt, bandage compound, salve, animal feed, pumpkin pie and roast potato source mappings from approved doc 63.
- Preserve the exact planned icon keys, closed Orchard palette and existing gameplay data. Record shape/material review in [the correction art handoff](https://wiki.orchard.dastari.net/Art/Sprites).
- No licensed source pixels, generated PNGs, gameplay references or deployment are included; the client asset bundle must precede later content activation.

## 0.26.0 — 2026-09-23

### Object state runtime

- Persist authored object state and growth anchors with bounded lazy catch-up, historical weather/calendar epochs and isolated scheduled transactions. Route spawn/place, interaction and explicit state mutations through approved lifecycle callbacks and transition graphs.
- Resolve sprite, footprint, light, shadow, global-light reception and interaction availability from ordered state overrides. Replace map light asset lists and tree-prefix shadow inference with authored object bindings.
- Add dual-read resource/crop object projections while preserving legacy row identities, harvest/farming authority and stage artwork. Keep all schema changes additive; no deployment or destructive migration.
- See [object runtime specification and handoff](https://wiki.orchard.dastari.net/Content/Objects%20%26%20Machines) for validation, integration and migration boundaries.

### D6 runtime consumers and percentage hazards

- Wire shared medium admission to prediction, authority movement, NPC AI, projectiles and gameplay placement while preserving independent geometry and explicit legacy/shadow modes. The authored bootstrap policy remains shadow.
- Author boat/mount/creature/enemy grants and approved lava 10% / shroom-water 2% maximum-health damage each second. Boat/water-walk admission is separate from toxin immunity.
- Add private fractional hazard state, existing knockout/rogue recovery and environmental encounter completion without synthetic player credit. Offline ticks never accrue exposure.
- Add generated/compiled/chunk medium parity and authority persistence/recovery regression tests; document policy bounds, editor boundary and release gating on the wiki page [World/Traversal](https://wiki.orchard.dastari.net/World/Traversal).
- Content: 920 definitions, 585,179 runtime bytes (a69b62bf), +2,461 bytes; measured guard 572 KiB.

### Shared growth timing

- Extend shared timing to crops, tree regrowth, fruit ripening and authorized generic lifecycle snapshots. Dry/dormant crops display paused reasons; conditional growth budgets are distinguished from finish deadlines.
- Inspect projected crop tiles and authored resource targets independently of action reach, with row-revision spatial caches and unchanged authority settlement. Preserve Soil Whisperer water details.
- Reuse stateful lifecycle deadline math without exposing private anchors or adding scheduled writes. Client 0.22.0, sim 0.24.0, UI 0.23.0.

## 0.25.2 — 2026-09-23 — reviewed source integration

- Combine sparse music, multi-space reads, authored progression, reviewed lifecycle hooks and blob47 rules.
- Require world-operation scope for spatial reads and loot/progression scope for progression authoring.
- Regenerate combined contracts, pin the historical migration snapshot, and measure the 604 KiB content budget.
- Production source matches the passing PR87 rehearsal; no deployment or later runtime activation.

## 0.25.1 — 2026-09-23 — lifecycle object and narrative hooks

- Add v2 reviewed object, NPC, dialogue and quest lifecycle callbacks with typed engine capabilities, bounded execution and exact-source hash approval. Preserve v1 item artifacts.
- Bind object event/state transition callback references to their owning definition; raise state exit/enter and action-objective notifications from existing world authority paths. Add graph event verbs and regenerate form schemas.
- Reject type assertions, interpolated string expansion and bigint operations that could evade the callback AST budget.
- Validate v2 source, generated code, metadata and provenance in lifecycle build/integrity gates. New checked-in bundle is empty; release remains separately reviewed. See [F3 specification and handoff](https://wiki.orchard.dastari.net/Studio/Authoring%20Suite).

## 0.25.0 — 2026-09-23

### D6 traversal authoring groundwork

- Add authored `world_rules` traversal policies, explicit actor/mount/effect grants, independent hazard cadence, and a shared medium predicate/classifier.
- Add a bounded cached collision projection with explicit legacy/shadow/active results and immutable shadow differences for integration. No gameplay call site switches in this groundwork.
- Keep the bootstrap policy collection empty pending owner hazard balance/access decisions. D6 runtime integration, terrain-role coverage and live activation remain incomplete; see [World/Traversal](https://wiki.orchard.dastari.net/World/Traversal).
- Sim 0.23.0; tools 0.21.0. Existing definitions and saved rows retain compatibility.

### Blob47 farmland and native fringe rules

- Move blob47 farmland and native grass fringe frame selection/composition into authored catalogue data, preserving all pre-migration pixels. Hoed and authored farmland share the same resolver; wet occupancy remains independent.
- Add optional masked neighbour matches and ordered independent layers to the generic interpreter, with strict validation and compiled terrain lookups. Regenerate Studio field schemas.
- Pin complete farmland/fringe layer goldens and update the measured content envelope to 602 KiB (616,383 runtime bytes).

### Shared workstation timing

- Restore authored countdown/status panes for furnaces, cooking fires, presses, fermentation vessels and barrels using one read-only timing projection. Closed station completion is estimated until settlement confirms output.
- Inspect processor timers across their authored target/footprint without action-reach restrictions. Cache definition metadata, projections and formatted labels without per-object intervals or timer writes.
- Share kit timing presentation between game frames and hover while preserving the independent Studio bundle boundary. Client 0.21.0, sim 0.23.0, UI 0.22.0.

## 0.24.1 — 2026-09-23

### Simulation clock for workstation and job progress

- Fix workstation and private-job progress using calendar offsets: elapsed time now uses the authoritative simulation clock exclusively, while date/weather/moon displays retain calendar time. Client 0.20.2.
- Document the shared timing delivery plan and add large-offset, reconnect and UI clock-wiring regressions.

- Integration: sim 0.22.2 includes catalogue field schemas; 14 reviewed cliff
  golden hashes now track PR62 while every other resolver hash stays unchanged.

### Studio 0.14.1 space metadata retry

- Studio 0.14.1 retries read-only space metadata when the shell connects or its signed-in identity/role changes.

## 0.24.0 — 2026-09-23

### Content-addressed atlas pages and asset packs

- Build content-addressed atlas pages, deduplicate identical seasonal/shadow variants, and retain unchanged atlas files across worker releases in a bounded immutable cache.
- Add opt-in semantic asset packs, lazy per-pack metadata, and chunk-prefetch APIs. Keep consolidated gameplay/Studio loading as the default pending the separate spawn-dependency/runtime migration.
- Tools 0.20.0, UI 0.21.0, client 0.21.0; full sprite/season/shadow-omit pixel parity verified.

### Rule catalogue, D6 medium metadata, permission scopes and schema forms

- Add optional per-role traversal medium metadata (D6), with no runtime movement switch.
- Add the versioned, validated tileset rule catalogue and deterministic mask/role interpreter. Existing cliff content stays unchanged.
- Fence/hedge compatibility assets and frames are authored data; live Studio and game objects join by definition membership and `connectsTo` IDs/tags. Runtime content can replace join art without changing code.
- Keep complete formatted catalogue definitions in the Tiles JSON editor instead of clipping them at 32 KB.
- Pin pre-migration resolver outputs for raised terrain, transition/shore, blob47/farmland, waterfall lanes, cave patches and connect4 masks.

- Add server-enforced Studio domain scopes with additive grant overrides, legacy access compatibility, audited previews, stale-state protection and idempotent audit receipts.
- Check all content kinds in publishes, deletions and restores, and gate administration families. Studio mirrors private scope state in tool access.
- Bind script review records to artifact hashes and authenticated authors; require a separately scoped approver. Reviewed warm-build release gates remain required.

- Integrate object-archetype form schemas, omitting excluded optional-never keys;
  arrange the schema specimen beside data controls to avoid district overlap.

- Studio 0.14.0 replaces leaf-only definition fields with schema forms, optional components, array add/remove/reorder, enum choices and typed references. Items, Narrative and World Tables retain advanced JSON and existing validation/publish gates.
- UI 0.21.1 adds reusable schema forms, array editors, reference pickers with preview and used-by panels. Sim 0.22.1 exports type-derived schemas for all 25 content kinds with regeneration and bootstrap parity checks.
- New item/recipe actions create local drafts; references open the selected definition, using World Tables for kinds awaiting specialized selectors.

### Studio multi-space reads

- Studio 0.14.0 uses per-space viewport subscriptions, all-space presence, authoritative space metadata and bounded server entity pages including crops. Adds F5 picker sources and a read-only runtime-space route/data boundary for the later World Map canvas.
- Sim 0.22.0 shares static, homestead/residence/cellar and rogue space resolution with portal links. World 0.21.0 and bindings 0.16.0 add admin-gated registry and indexed cursor paging without exposing private run state or reviving retired farm parcels.

### Named balance and progression content

- Author named combat, world-policy and residence balance fields with legacy tuple compatibility.
- Move XP curve, level cap, respec ladder and 16 activity awards into validated progression content; live world and character/skill UI read published tuning.
- Expose balance and progression through Studio World Tables; preserve current runtime values with migration parity tests.

### Chunk materialization groundwork — sim 0.22.3 / engine 0.20.3

- Integrate typed sparse cell-part reconstruction and reuse the catalogue
  medium contract; retain generated-world and authored-part round-trip parity.
- Add versioned per-cell medium and independent solid blockers for D6; retain
  unchanged walking/boat parity channels until the later ability-based runtime.
- Add SHA-256-addressed 64×64 static world chunks with one-cell halos, signed
  elevations, ordered authored/generated records, exact generated resource IDs,
  and an optional cell-part section.
- Add an offline materializer and actual-server parity oracle, plus a compatible
  `ChunkTerrainStore`. Runtime subscriptions and world schema are unchanged.
- Preserve independently captured client/server collision channels; validate
  bootstrap goldens and the local authored-map snapshot before runtime migration.
- See [materialization procedure](https://wiki.orchard.dastari.net/World/Chunks%20%26%20Streaming) for commands,
  format details, asset-index integration, and the subsequent streaming boundary.

### Studio 0.13.3 — ownership marker token integration

- Preserve P0 ownership and P1 exact terrain parts under the kit gate; move all
  live-marker colours to spatial tokens and remove the temporary controller exception.

## 0.23.2 — 2026-09-22

- Correct desert, shroomland and volcanic cliff courses; restore native shroomland inverse corners and per-family cap/floor references (sim 0.21.1).
- Studio 0.13.2 repairs conflicting diagonal insets only around Smart Placement strokes; Exact Placement and existing maps remain valid. Stone cliff brushes select matching grass 1–4.
- Engine 0.20.1 renders explicitly authored desert/shroomland cap materials from the selected native family.
- Regenerate independently reviewed native examples with corrected diagonals, matching grass/desert/volcanic ground, cyan oasis water, and explicit withheld interior assemblies where source roles remain unverified.

## 0.23.1 — 2026-09-22

- Studio 0.13.1 paints newly loaded palette thumbnails while the placement-mode menu stays open, preserving its selection and drawer scroll.

## 0.23.0 — 2026-09-22

- Studio 0.13.0 restores Marlow's live camp path under Generated Base and removes the proven duplicate 47-frame path bank from Exact Placement without deleting saved IDs.
- Assets 0.18.0 imports 38 exact paving variants and repairs empty desert grass/interior wall imports with complete native source coverage. Tools 0.19.0 adds deterministic import and atlas audit tooling.
- Adds the source-linked atlas inventory and visual terrain joining guide: all 1,320 registered assets, 1,233 source files, 22 runtime biomes and 8,448 neighbour-mask cases, with explicit unimported/unverified source gaps.
- Includes the Studio 0.12.1 legacy joined-fence drag footprint repair; records the read-only live-map duplicate audit.

## 0.22.1 — Legacy fence movement

- Match older automatically joined fence and hedge selection/placement footprints to their one-cell rendered segments. Moving a legacy segment back into a joined row now commits correctly.
- Save one-cell geometry for only the edited instance, with atomic undo and small-delta publication; retain Exact pieces, gates, scaled objects, and untouched legacy prefabs.

## 0.22.0 / Studio 0.12.0 — Smart placement and stable object editing

- Use compact parchment tooltips, persistent drawer scrolling, larger tool buttons, native scrollbar art and uncropped layer eyes.
- Select object silhouettes, delete through a right-click menu, and edit labelled properties without a redundant Selection dropdown.
- Group joinable objects and terrain materials in Smart placement; expose individual pieces in Exact placement. White picket fences use one-cell geometry and local connections; reject new same-layer object overlap.
- Share typed object appearance and growth rules between Studio and the game renderer. Publish live resource growth and health edits as atomic, conflict-checked deltas applied once, preserving subsequent gameplay growth.
- Invalid map geometry remains allowed. No whole-map placement repair or new database schema is introduced.

## 0.21.3 — Clearer workbench artwork

- Published with the Update Ready dialog spacing fix through PR57; all 5,992 release tests and strict reconnect checks passed. See [History/Releases 0.21](https://wiki.orchard.dastari.net/History/Releases%200.21) for artifacts and observer-milestone recovery evidence.

- Rework the crafting workbench for its native 32-pixel width: quieter wood, clear plank seams, a readable mallet and a connected iron vise. Preserve the two-tile size, collision and interactions.
- Retain the original high-resolution artwork alongside the revised AI source and reproducible sprite import.

## 0.21.2 — Update dialog spacing

- Raise Refresh Now and Later inside the Update Ready dialog so both buttons clear the bottom frame; pointer targets follow their visible position.

## 0.21.1 — September 22 integrated release

- Combine Studio freeze recovery, atomic map deltas, responsive terrain and Canopy selection with NPC camera alignment, world interaction registration, the two-tile crafting workbench and picked-fruit visuals.
- Preserve all six PR histories and their highest workspace versions; release scope and verification are recorded in [the release handoff](https://wiki.orchard.dastari.net/History/Releases%200.21).
- Record the owner-approved workbench relocation with unchanged chest contents and the dedicated development account’s verified Admin publishing access.

## 0.21.0 — Picked fruit disappears from trees

- Picking apples, pears, peaches, or cherries now shows the matching fruitless tree until fruit ripens again.
- Reuse the existing native fruitless sprite, preserving tree position, scale, sway, and sapling/stump states.
- Select visuals from shared authoritative harvest state so reconnects and other players see the same fruit availability.

## 0.20.0 / Studio 0.11.0 — Responsive terrain and selection

- Keep hover outlines and palette tooltips stable through control rebuilds; size inventory reticles to each palette button and center compact layer rows.
- Show selected tree/object sprites and the resolved tile composition. Move Canopy resource trees in local drafts, with atomic placement deltas that preserve identity, harvest state, and generator reconciliation.
- Keep material painting at the existing elevation, create complete 2×2 height footprints, and continue grass-water banks with Auto surround. Limit assistance to each placement and its immediate neighbors; preserve manual geometry and make whole-map design checks opt-in and advisory.
- Avoid repeated whole-island cliff generation and whole-document work during a stroke; coalesce draft persistence after drawing and flush it on navigation.

## 0.19.0 / Studio 0.10.0 — Atomic map delta publication

- Publish only changed map entries and removals against a verified live base; deleting a tree no longer uploads the entire map or exceeds the server's payload limit.
- Apply deltas atomically on the authority with revision/hash conflict checks, full map validation, retry receipts and existing history/game subscriptions. Existing snapshot callers remain supported without a database schema change.
- Keep rejected drafts and show visible publish failures with retry/dismiss controls. Preserve edits made while a previous publication is awaiting its live receipt.

## 0.18.4 — World interactions and crafting workbench

- Empty hotbar rows no longer show missing-item question marks; real unknown items retain fallback artwork.
- Nearby E actions, including picking ripe fruit, remain visible alongside selected-item F hints.
- Route nearby interaction selection through a provider registry supporting UI-opening and action callbacks, deterministic proximity, unregistering and exclusive dismount. Existing adapters retain their authority/reach rules.
- Replace the table-derived workbench with dedicated AI pixel art, a two-tile footprint, carry/placement support and three-hit axe dismantling that returns its four planks. Validate and target both occupied tiles.
- Document current direct anvil repair, its material/currency cost, and the unshipped repair panel. Client 0.18.2; UI 0.18.1.

## 0.18.3 — NPC camera alignment

- Keep resting and sleeping animals fixed to the ground while the player moves by aligning all world layers to the same camera pixel grid.
- Preserve NPC/player movement interpolation and stabilize actor rounding at higher rendering resolutions.
- Record the measured cause, regression coverage and release handoff in [the investigation](https://wiki.orchard.dastari.net/Architecture/Client).

## 0.18.2 / Studio 0.9.3 — Live map freeze recovery

- Load the player appearance/held-light, enemy, mount and wildlife artwork used by Studio's live map before rendering actors, fixing repeated missing-art exceptions that froze the canvas.
- Store map drafts with lossless compact JSON so the published town fits browser storage. Storage failures preserve the open map and previous saved draft, show an export warning once, and no longer interrupt checkout or editing.
- Preserve explicit conflict resolution and existing local drafts; no map or content publication is part of this Studio update.

## 0.18.1 — Ripe fruit when a tree is chopped

- Chopping a ripe apple, pear, peach or cherry tree again drops its fruit, the Orchard Seed Saver seed roll and Farming XP along with the wood.
- Chopping a tree whose fruit was already picked still drops wood or sticks only, until that fruit ripens again.
- Picking with E or touch is unchanged.

## 0.18.0 / Studio 0.9.2 — Integrated town and live editor

- [Player-facing notes for 21 September](https://wiki.orchard.dastari.net/History/Willowharbour%20Town%20Passes) cover the integrated gameplay, town, artwork and Studio updates; publication evidence is linked there.

- Combine the refined town, persistent streetlights and connected scenery with Studio’s local draft editing, native joins and incremental rendering.
- Preserve both shared rendering paths and the canonical content validation and serial timing-test gates.

### Release verification

- Regenerate canonical space/object property ordering and check exports early in CI;
  definition values and the approved content hash are unchanged.

- Preserve a separately reviewed Studio artifact during guarded schema migrations
  after source-manifest, installed-output, UI-kit and generated API checks.
- Document the encrypted dedicated development account and verified Content
  Editor grant for future agents.

- Run CPU-heavy town/Studio fixtures and UI timing budgets in the serial,
  non-coverage test lane, preserving all assertions and existing timing limits.
- Allow guarded same-schema world releases to preserve the independently reviewed
  installed Studio artifact with exact manifest and static validation.

## 0.17.1 — Willowharbour headwaters and finishing details

- Make streetlamps 3.5× brighter within their existing light radius and use the matching bright native lantern frame.
- Complete bridge undersides with native stone arches over animated river water.
- Connect an upper freshwater lake to the town river with a complete animated waterfall anchored on the cliff plane.
- Keep fences off shallow turf shelves and flowers out of fence cells and gateway approaches.

## 0.17.0 — Connected town scenery and inhabited rooms

- Resolve native wooden, large wooden, picket, stone, large stone and hedge boundaries from cardinal neighbours; player-built wooden fences now use all sixteen native joins.
- Close shallow bank contours with native inner/outer corners and two-cell returns; repair the farm gateway and remove decorative Willowharbour chests.
- Persist streetlamp Auto/On/Off modes through ordinary world objects and interactions; synchronize native artwork and emitted light with world time.
- Join native interior wall caps and sides, place supported windows, and redesign all ten interiors around their room functions and clear circulation.
- Record independent Astra visual acceptance and saved-map upgrade rehearsal.

## 0.16.1 / Studio 0.9.1 — Immediate local map editing

- Enlarge object and terrain palettes, use generated pixel tools on one row, native inventory reticles and framed in-game category icons. Keep footer chrome intact and place explicit Publish below Auto.
- Support right-drag panning, dragging objects from the palette and immediate artwork movement while dragging placed objects. Draft edits remain local until Publish.
- Update sparse terrain cells and affected ground chunks without blanking the map; preserve terrain picking, inherited materials and undo behavior.
- Load all tree growth/depletion artwork, retain resource definition identities and keep tree sprites visible at overview zoom.
- Split selection preview/properties and compact layer rows into independent right-hand panels.
- Add local browser fixture and regression coverage for tree rendering, terrain parity, cache retention, drag/drop and footer layout.

## 0.16.0 / Studio 0.9.0

### Live map authoring (Studio 0.9.0)

- Require sign-in and a verified live map before opening the Studio workspace; remove offline/connect toolbar controls.
- Replace map drawer dropdowns with six tools, searchable virtual object/material icon grids, category filters, reticles, height controls and an Auto surround preference. Simplify each layer to visibility and selection.
- Put authored and live resource trees under Canopy and render resources at overview and detail.
- Preserve material, biome and collision together; constrain raise/lower to the active plane, generate local footprints, and retain interior floor and grass-family rendering.
- Share height-aware native fence/hedge joins between Studio and gameplay, with persisted editor overrides. Audit all tile assets and native art limits in [generation rules](https://wiki.orchard.dastari.net/World/Tiles%20%26%20Rules).
- Studio deploys independently; game/authority updates remain subject to a separate release.

### Willowharbour river town refinement

- Continue the river through the town to a sandy estuary, with four traversable bridges and preserved door/return routes. Add shallow native turf banks, cultivated flower beds, mature garden trees, white picket garden returns, connected hedge corners and a cobbled civic square.
- Add streetlights at bridges and public junctions using the shared warm authored light component.
- Separate domestic interior wings with capped and vertical wall faces; give the inn, barn, greenhouse, shop and smith distinct functional envelopes and preserve room/service access.
- Fix freshwater-to-ocean bank transitions and lock mature tree species independently of the decorative asset catalog.
- Preserve current-main integration and document independent Astra reference comparison.

## 0.15.0 / Studio 0.8.1 — Branch integration

- Integrate the reviewed Studio editor, six connected gameplay slices, Willowharbour,
  hoe/fish fixes, action baselines, catalogs and operational/design audits.
- Preserve Agent Mail startup guidance and all feature histories; refresh combined
  content and action baselines with independent Studio versioning.
- Consolidate review through one integration PR and retire stale worktrees only
  after preserving their committed work and non-reproducible local evidence.

### Publishing guidance (2026-09-17)

- Documented release-lane selection, encrypted shared-preview credential handoff,
  refresh validation, content equality and signed-in verification for future agents.

### Planning

- Specify unified tool/spell actions, modifiable targeting and resource costs, exact
  G-debug limits, and a dedicated repair UI with atomic output-to-cursor collection.
  Record phased delivery and anti-duplication gates; no runtime changes.

### Documentation

- Audit current and planned gameplay loops against source, identify weak links and
  stale design status, and propose an estate → outing → return progression network.
  See the [gameplay loop dependency audit](https://wiki.orchard.dastari.net/Roadmap/Gameplay%20Loop%20Connections).
  No gameplay behavior or balance values change.

### Frontend asset delivery audit

- Document measured frontend payloads, live cache/compression behavior, and
  prioritized asset-loading improvements for catalog growth. Include validation
  criteria and implementation handoff; no runtime or deployment changes.

### Icon audit

- Audit 336 item definitions and 66 skill nodes against the new Kenmi premium
  icons. Prioritize the hammer and six shovel tiers, plus 13 other first-pass
  replacements, a cellar bottle candidate, verified
  source coordinates, and keep/defer decisions without changing runtime artwork.

### Reference library

- Refresh stale Cute Fantasy catalog paths after the prior library reorganization
  and classify existing generated tool-progression references as concept-only.

- Index Kenmi’s 6,982 premium icons across nine native category sheets, with
  complete vendor-number-to-sheet coordinate lookup and source licence provenance.
  Verify redundant individual/scaled exports against retained native artwork and
  preserve the original archive in a local backup outside the indexed library.

## Studio 0.8.0 — Integrated reviewed editor

- Bring the reviewed Studio canvas UI kit and tools into the repository while
  keeping the game UI and Studio build/service independent.
- Share current runtime packages and canonical UI symbols; replace the external
  source overlay with a reproducible single-repository staged build.
- Retain live-map verification, draft safety, UI-kit checks, and rollback evidence;
  archive and retire the external source, remove six merged worktrees, and preserve
  active work plus checked rollback artifacts.

## 0.14.0 — Connected estate progression

- Train Farming with fishing catches (5 XP) and ordinary pool depletion (+10 XP), including Farming XP for tutorial catches. Preserve existing Explorer XP and all purchased skills.
- Price the East and South residence expansions at 60,000 and 180,000 bronze respectively (240,000 combined), retaining existing rooms and all bottle values, Vintage multipliers and first-bottle quest rewards.
- Add a source-derived production pacing report and make village-order comparisons read the same housing quotes as the game.

## 0.13.0 — 2026-09-21

- Completing all 12 Delve rooms and claiming the final guardian boon now permanently reveals the Delver Memorial Planter recipe, an optional residence keepsake crafted with stone, fiber and sunflowers.
- Track full Delve victories independently of temporary boons/currency. Content-disabled rewards are repaired on reconnect; death and abandonment grant no completion reward.
- Preserve completion receipts across quest resets and restore run-entry vitals as before.
- Keep the earned planter nonbuyable in authored commerce; reject purchase prices, including zero, in reward validation.

## 0.12.0 — 2026-09-21

- Mature apple, pear, peach and cherry trees now offer renewable E/touch fruit picking every game day, with ripening countdowns and existing seed-saver rolls. Picking preserves the tree; axe felling yields forestry materials only.
- Require a living player, current inventory protocol and unlocked persistent inventory before picking; rejected attempts leave the harvest and its rewards untouched.
- Persist readiness independently of tree health with an additive defaulted schema migration; inventory overflow uses the existing reserved drops.

## 0.11.0 — Village order specialist meals

- Learn Pantry Lunch after delivering two distinct raw products and one preserved product; learn Cellar Supper after two raw, two preserved and one bottle delivery. Repeat orders retain existing bronze payments.
- Track the next permanent recipe directly in Village Orders and receive a learned-recipe notice. New meals combine preserved produce with fresh crops to restore 36/48 hunger.
- Persist bounded private progress and grant recipe knowledge atomically with delivery receipts. Existing orders begin the new milestones at zero because historical receipts do not retain product diversity.

## 0.10.0 — Preserved expedition provisions

- Eat any preserved crop to restore 12–23 Hunger during outdoor work and expeditions. Full Hunger leaves the portion untouched; successful consumption records the existing food statistic. Preserving, prices and village orders retain their current behavior.

## 0.9.0

### Willowharbour town and interiors

- Round the western island into coves and headlands with varied beaches and northern stone shelves. Replace grid-based trees with deterministic mixed-age groves and undergrowth.
- Add native grass transitions to stone and rural dirt paths; furnish the inn garden, market, pond, craft yards, cottage gardens and farm with streetlamps, well, troughs, crops and livestock.
- Design furnished interiors for all ten buildings, including both cottages, barn and greenhouse; connect every door in both directions and add room-specific floor materials.
- Add a conflict-checked offline upgrade against a reviewed prior map export. Preserve the main island, Cinderwake and the Studio renderer guard.
- Measure the expanded content at 546,411 bytes (+1.81%) and set its subscription budget to 534 KiB.

### Pomace compost

- Handcraft four Pomace and one Fiber into Compost. Select it and use F or the primary pointer action on a growing crop to advance its growth by 25%, once per planting.
- Record one lifetime `compost_applied` statistic per successful treatment for future quest/milestone connections, with no treatment XP.
- Settle elapsed growth before treatment, cap progress at maturity, and keep failed, unauthorized or repeated applications free of inventory changes. The new crop marker defaults to false for existing plantings.

## 0.8.5

### Unified action baseline tooling

- Begin P0 with a generated inventory of every live bootstrap item variant, current action owner, lifecycle triggers and numeric authored values. Add `actions:baseline -- --check|--write` and make drift a normal test failure.
- Add current-main geometry and bow charge goldens for the future tool/spell migration, plus ownership validation tests.
- Record the repair cursor/escrow requirements, pending gameplay PRs and remaining P0 audits in [the implementation handoff](https://wiki.orchard.dastari.net/Roadmap/Unified%20Actions%20%26%20Repair%20UI). This slice does not enable the new action system or repair UI.

### Hoe and swimming fish fixes

- Route F with a hoe to tilling, crop uprooting, or soil restoration instead of
  an entity-only swing. Both the swing and direct-use shortcuts yield to the
  farming action; damaged tools still repair at a faced anvil.
- Draw fishing pools with the fish sprite’s `sway` animation. The earlier art
  lookup fix found the correct sheet but requested its nonexistent `base` frame,
  leaving randomly spawned pools invisible. Depleted pools remain hidden.

## 0.8.4 — Anvil repair release

- Repair tools at an anvil again. Since the facing-swing change, F swung any tool
  with an authored swing, which is every pickaxe, axe and hoe, before the anvil
  branch could run. A damaged tool faced at an anvil now repairs; an undamaged
  one, or one facing anything else, still swings.
- Increase the measured content payload budget to 525 KiB for the existing heavy-station carry definitions.

## 0.8.3

- Carry placed barrels, fermentation casks, fruit presses, furnaces and anvils
  again. The content pack authored no carry policy for them, so F did nothing and
  the authority answered "not carryable". Each is now a heavy station: it is
  carried in both hands as the same world entity, contents and all, and never
  enters the inventory. Faced heavy stations show a `[F] CARRY` hint.
- Climb the cellar ladder from the tile directly below its bottom rung. The
  ladder art is drawn from its foot, so it stood three floor rows above the
  climb tile; the exit portal and the trapdoor arrival now sit on the chamber's
  first two floor rows and existing homesteads are repaired on connect.

- Repair mining after the facing-swing change. A pick swing measured a resource's
  contact point from the feet while the point itself is authored at chest height,
  which cost an upward swing more than half its reach; and the swing key returned
  before the cellar-wall strike it cannot perform, so cellar walls could not be
  mined with F at all. Swing reach and arc are unchanged.
- Draw fishing pools from their authored nature artwork again. A resource whose
  visual names a decoration family resolved to no atlas entry and rendered the
  placeholder "?" tile.
- Rain now waters crops. While a shower runs, every crop tile in an open-air space
  — the island and every homestead, never a residence or cellar — is topped up on
  the weather sweep, with growth settled first so no progress is lost. Tilled soil
  without a crop keeps its own decay timer.
- Climb a cellar ladder only from the tile at its foot while facing it. The prompt
  no longer reaches sideways or diagonally past nearby objects, and the reducer
  enforces the same tile and facing.
- Count a placed anvil as the crafting station its recipes require. Anvil recipes
  such as the watch reported "REQUIRES AN ANVIL WITHIN 2 TILES" even while the
  player stood against one, because a placed anvil reported no station at all.

- Draw fishing pools from their authored nature artwork again. A resource whose
  visual names a decoration family resolved to no atlas entry and rendered the
  placeholder "?" tile.
- Rain now waters crops. While a shower runs, every crop tile in an open-air space
  — the island and every homestead, never a residence or cellar — is topped up on
  the weather sweep, with growth settled first so no progress is lost. Tilled soil
  without a crop keeps its own decay timer.
- Climb a cellar ladder only from the tile at its foot while facing it. The prompt
  no longer reaches sideways or diagonally past nearby objects, and the reducer
  enforces the same tile and facing.
- Count a placed anvil as the crafting station its recipes require. Anvil recipes
  such as the watch reported "REQUIRES AN ANVIL WITHIN 2 TILES" even while the
  player stood against one, because a placed anvil reported no station at all.

## 0.8.2

- Add a hammer button above the crafting spanner to toggle the build menu without a
  keyboard. Move the weapon shortcut above it to keep touch targets separate.

- Account for the published content hash in village-order quote verification while
  still checking every price, quantity, receipt and player-state field.

- Keep first world connection, subscription hydration and initial retries in the
  normal gateway loading window. Show Reconnecting only after an entered world
  loses its connection; retain update, offline and sign-in recovery actions.

## 0.8.1

- Correct horse/boat interaction reach from 32 tiles to 2, horse dismount distance
  from 18 tiles to 1.125, and horse wander radius/speed to their original units.
- Prioritize dismounting on E while mounted, including beside homestead entrances,
  and use authored mount reach consistently in client targeting and server checks.
- Resolve wildlife and enemy action targets through their active creature/enemy
  definitions so valid sword/axe targets no longer fail as missing NPC definitions.
- Interpolate NPC/mob positions between rendered frames using the same frame
  fraction as the camera and players.
- Swing axes, swords, picks and hoes in the player's facing direction without a
  selected target. Hit every contact in the authored arc; spend stamina once and
  apply durability wear per contact, completing the swing before a tool breaks.
- Use a shorter, narrower pick arc. Preserve mining tiers, ownership and loot
  rules; left-click retains explicit cellar excavation and farming operations.
- Show a single-line tool name immediately, then detailed information after a
  short hover in a bounded panel above the hotbar, including current durability.
- Publish corrected NPC/item content and generated lifecycles with the module/client update.
  No stored schema changes; existing player and horse positions are preserved.

## 0.8.0

- Regenerate world client bindings for the five existing legacy-farm admin endpoints
  so the guarded release can verify exact module/client API parity.

- Mature apple, pear, peach and cherry tree harvests can drop a matching plantable
  seed (5% base chance). Orchard Seed Saver adds 10 percentage points per rank,
  reaching 35% at rank three. Plant on clear grass or tilled soil in the homestead or
  overworld; the matching sapling grows and regrows normally. Tilling is optional.
- Advance the fruit-tree harvest ordinal for fresh rolls after regrowth and
  preserve player-planted trees during generated-world reconciliation.
- Publish module, resource/item/skill content and generated lifecycle artifacts
  together. No database schema migration.

## 0.7.1

- Narrow the cellar wall ladder's interaction reach to the tile column in front of it.
  The ladder no longer claims the prompt from chests, crops or furniture placed a tile
  to either side. Prompt and authority share one reach contract.

- Run exhaustive procedural-terrain and survival-world suites without coverage
  profiling as part of `npm test`; retain every test and enforce unchanged source
  coverage thresholds in the remaining suites.

- Remove repeated world-module parsing from the cooking release gate and avoid
  parsing files without protected table names; retain mutation checks and test deadlines.

- Allow authorized content editors to repair verified historical packs before gameplay initialization; preserve strict publication results and isolate recovery disconnects.

- Preserve rotated release credentials through signing-key outages while withholding unverified identity tokens.

- Repair hosted CI prerequisites, dry-run portability and portable Keccak hashing;
  retain local licensed-art checks and pin reviewed imports for public CI.

- Allow verified historical content to be read during upgrades while strictly
  validating the candidate and preserving conflict checks and live-only content.
- Explain incompatible game content instead of labeling it a reconnect failure.
- Restore Sort & Stack for both chest and backpack panes in authored chest windows.
- Add shared chest inventory search by item name or ID, preserving physical slot
  routing for filtered items. Search stays above the hotbar when resized.

## 0.7.0

- Mining payout and depletion XP now goes to Farming, matching its skill branch.
  Historical XP is preserved. Integration review and validation: [PR #6](https://github.com/Dastari/orchard-cellar/pull/6).

- Efficient Strikes now improves cave-wall excavation as well as ore-node mining.
  Fresh walls take 5–6 / 4–5 / 3 hits at ranks 0 / 1 / 2. Mixed-rank contributions
  and existing partial wall progress are preserved.
- Rockhound applies the same authored bonus-fragment roll to ordinary rocks,
  basalt and completed cave walls. Mother Lode also rewards eligible rich pure
  cinder and emberglass veins without replacing their primary material payout.
- Silver Pickaxe durability is 1,500, twice Iron Pickaxe. Its other stats and full
  repair cost (one Silver Bar plus five bronze) are unchanged.
- The private cellar_dig_progress table gains an appended default-zero work
  column. Release module and content together; no production deployment is part
  of this PR. Existing Silver tools gain the new maximum on repair.

### Harvest and cellar repairs

- Estate barrel/vintage upgrades apply in the cellar and residence, with an
  accessible upgrade menu in all home spaces.
- Clarify preserving barrels versus fermentation casks; preserve existing IDs,
  inventory and recipes.
- Implement Green Thumb, Seed Saver, Bountiful Harvest, Tender Hand, Soil
  Whisperer, Barreling, Master Grower and Harvest Festival. Enable the existing
  Sprinkler Engineering and Greenhouse Charter unlocks with prerequisite checks.
- Keep visitor growth/timing displays aligned with the active estate's skills
  and upgrades. Fix preserving timing when inputs occupy a nonzero slot.
- Add deterministic probability, daily boundary, authority, input restriction,
  processor and UI regression coverage.
