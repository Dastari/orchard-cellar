export interface HelpIllustration {
  readonly itemKind: string;
  readonly caption: string;
}
export interface HelpTopic {
  readonly title: string;
  readonly entries: readonly string[];
  readonly touchEntries?: readonly string[];
  readonly illustrations?: readonly HelpIllustration[];
}

/** Player instructions only. Patterns and ingredient lists belong in the recipe book. */
export const HELP_TOPICS: readonly HelpTopic[] = [
  { title: 'Movement', touchEntries: [
    'Drag the thumb pad to move. Lift to stop.',
    'Pinch the world with two fingers to zoom.',
    'Tap a hotbar slot to select an item or use a spell.',
    'Tap the gear, then Settings to swap sides or raise the controls.',
  ], entries: [
    'WASD or arrows: move in eight directions. On touch devices, drag the left thumb pad.',
    'Hold Shift while moving to sprint. Sprinting spends Vigour; pause to recover when you run low.',
    '1-0: select the item or use the spell on that hotbar slot; 0 is the tenth slot.',
    '- / + or the world mouse wheel: change world zoom. Shift - / + changes interface scale.',
    'Use Settings to adjust sound, display and touch controls. The menu offers full screen on supported browsers.',
  ] },
  { title: 'Actions', touchEntries: [
    'Tap E to talk, open a chest or use a nearby station. Check the action hint first.',
    'Face your target and tap F to swing a tool or weapon.',
    'Tap a player or NPC to select them. Tap empty ground to clear your selection.',
  ], entries: [
    'E: use a nearby interaction, such as a chest, NPC, workbench, horse, doorway or pickup.',
    'F: swing an axe, sword, pickaxe or hoe toward where you face. Other selected items use their highlighted target.',
    'The touch E and F buttons perform the same actions. Read the nearby action hint when several interactions are available.',
    'Left-click a player or NPC to select them; click empty ground to clear the selection.',
    'Q: drop the selected hotbar item. Tools, food and placeables have different uses; their descriptions explain them.',
  ] },
  { title: 'Windows', touchEntries: [
    'On small screens, tap You and swipe up to find the purse.',
    'Tap the purse for Inventory or the wrench for Crafting.',
    'Tap your portrait for Character.',
    'Tap the gear for Skills, Quests, Settings and Help.',
    'Swipe up to read more. Tap the close button to go back.',
  ], entries: [
    'I: inventory. C: crafting. P: Character. K: Skills. L: Quest Log. O: Expedition Rewards.',
    'Hold Tab to show online players; release it to close the list. The player-list button keeps the list open for interaction.',
    'Enter or / opens chat. N: toggle nameplates. Z: hide or restore the interface.',
    'Esc: close the current window, go back, or open the menu when no window is open.',
    'Scroll a page with the wheel or its scrollbar. Page Up and Page Down move by a page; Home and End move to its ends.',
    'Stone-tinted players with a pulsing lightning nameplate are offline and cannot interact.',
  ] },
  { title: 'Chat and commands', touchEntries: [
    'Tap the speech bubble to read and write, and again to put chat away. Green means unread messages.',
    'Type a message for general chat. Start with /say for nearby speech or /shout to reach farther.',
    'Use /w followed by a name and message to whisper. Use /r to reply.',
  ], entries: [
    'Plain messages go to general chat. /say makes a nearby speech bubble; /shout or /yell carries a bubble farther.',
    '/whisper, /tell or /w followed by a player name sends a private message. /reply or /r answers the last incoming whisper.',
    'Tab completes chat predictions; Up and Down choose between them. Tab used inside chat belongs to chat, not the player list.',
    'The speech-bubble button collapses chat and turns green for unread messages.',
    '/baltop shows the leading player balances privately in your chat.',
  ] },
  { title: 'Help book', touchEntries: [
    'Tap a chapter tab, then a topic on the left. Read on the right.',
    'Swipe either page to scroll it. Close the book to return to the menu.',
    'For recipes, tap the book in Crafting.',
  ], entries: [
    'Choose a chapter tab, then a topic on the left page. The right page explains that topic and shows relevant tools or machines.',
    'Up and Down choose topics. Left and Right, or Q and E, turn to the previous or next topic. Scroll long pages to read the rest.',
    'Escape or the close button returns to the menu. This guide covers the activities available now.',
    'Recipe patterns live in the separate recipe book opened from crafting. This guide explains activities without listing recipes.',
  ] },
  { title: 'Inventory', touchEntries: [
    'Tap the purse to open Inventory.',
    'In Stack mode, tap a stack, then its new slot.',
    'Split takes half a stack or puts down one item.',
    'Move sends a stack to the other container.',
    'On a boat, use Move to load or unload the Cargo hold.',
  ], entries: [
    'Click a stack to hold it, then click a valid slot to place or swap it. Right-click takes half a stack or places one held item.',
    'A held stack stays on the cursor after mouse release. Left-drag over slots splits it evenly; right-drag places one in each.',
    'Shift-click moves a stack between the available containers. Double-click gathers matching items; double Shift-click moves matching stacks.',
    'Hover a slot and press 1-0 to swap it with that hotbar slot. Q drops one item; Control-Q drops the stack.',
    'Use the filter to find carried items and the sort button to tidy them. A backpack adds carried storage; equipment slots accept their matching item types.',
  ], illustrations: [{ itemKind: 'backpack', caption: 'A backpack expands your carried storage.' }, { itemKind: 'chest', caption: 'Placed chests hold goods separately from your pack.' }] },
  { title: 'Crafting', touchEntries: [
    'Tap the wrench to craft or tap E by a workbench.',
    'Tap the book and choose a pattern to fill an empty grid from your pack.',
    'Tap the result to craft. Check below the grid for missing materials, skills or stations.',
  ], entries: [
    'Press C to open the crafting grid, or use a placed workbench with E. The small book button opens your recipe guide.',
    'Choose a known pattern in the recipe book to fill an empty grid from carried materials. You can also arrange items yourself.',
    'A recipe book teaches and records patterns; carrying a book is not permission to craft. Ordinary patterns work even before they appear in your guide.',
    'Some special recipes require learned knowledge or a skill. Their requirement still applies, as do nearby stations and materials.',
    'Take the result to craft one item. Shift-click the result repeats while materials and storage allow. If the result is unavailable, read the requirement below the grid.',
    'New farmers begin with basic wooden-tool and workbench patterns in their guide. Books, plans and discoveries add more patterns as you explore.',
  ], illustrations: [{ itemKind: 'workbench', caption: 'Workbench: stand nearby to make items that need this station.' }] },
  { title: 'Tools and repair', entries: [
    'Use an axe for trees, a pickaxe for ore, a hoe for soil, a watering can for crops, and a rod for fishing.',
    'A successful tool contact spends Vigour and durability. Misses and rejected actions do not wear the tool.',
    'Durability bars change from green to gold to red. A broken tool stays in its slot until repaired.',
    'Select a damaged tool and press F while facing an anvil. A full repair costs 5 bronze coins and one piece of what the tool is made of: wood, stone or a metal bar. You keep the tool.',
    'Read item descriptions for tool strength, equipment slots and special uses. Better mining tools can work harder veins.',
  ], illustrations: [{ itemKind: 'axe', caption: 'Select the tool for the job.' }, { itemKind: 'anvil', caption: 'Anvil: repair your selected worn tool here.' }] },
  { title: 'Furnace', entries: [
    'Place a furnace and press E nearby to open it. Put a supported material in its input slot and fuel in the fuel slot.',
    'The furnace works automatically when it has a valid input and fuel. Its progress display shows the current conversion.',
    'A plank burns for 2 and a half minutes, wood for 5 and coal for 10. An iron bar takes 5 minutes: two planks, one wood or half a piece of coal.',
    'With nothing to make, the fire sinks to embers and keeps its remaining time. You can take unburnt fuel back.',
    'Collect finished goods from the output slot and keep inputs supplied for further work. Output slots are for collecting, not storing unrelated items.',
    'Smelting turns suitable ore into metal bars. The furnace also processes its supported clay and sand materials.',
  ], illustrations: [{ itemKind: 'furnace', caption: 'Furnace: input and fuel become finished goods in the output slot.' }] },
  { title: 'Cooking fires', entries: [
    'Campfires, cooking fires and the cooking range provide cooking slots. Press E nearby to open the station.',
    'Put suitable raw meat or fish in the input slot and planks, wood or coal in the fuel slot. Cooking starts automatically; take cooked food from the output when it is ready.',
    'One plank cooks 3 fish, wood 7 and coal 15. A new campfire has enough wood in it for a first meal. Light and warmth need no fuel.',
    'Read the progress display before collecting. Keep the output clear to make room for more food.',
    'Food descriptions explain what eating it restores. Cooking and crafting are separate activities; their guides and slots show what they accept.',
  ], illustrations: [
    { itemKind: 'campfire', caption: 'Campfire: cook supported meat and fish.' },
    { itemKind: 'camp_cooking_fire', caption: 'Camp cooking fire: another cooking station.' },
    { itemKind: 'cooking_fire', caption: 'Cooking fire: collect meals from its output.' },
    { itemKind: 'furniture_rustic_cooking_range', caption: 'Cooking range: a cooking station for the home.' },
  ] },
  { title: 'Fruit Press', entries: [
    'Apples, pears, peaches, cherries and grapes can be pressed. Strawberries cannot. Open a placed fruit press with E and put the fruit into its input.',
    'Pressing starts automatically. When it finishes, collect the must and pomace from their output slots.',
    'Must continues the cellar chain in a fermentation cask. Pomace is useful for composting and crop care.',
    'Watch the progress display, supply input and clear output slots to keep production moving.',
  ], illustrations: [{ itemKind: 'fruit_press', caption: 'Fruit → fruit press → must and pomace.' }] },
  { title: 'Fermentation Cask', entries: [
    'A fermentation cask turns suitable must into bottled goods. Place it, open it with E and add must to its input.',
    'Fermentation starts automatically when enough input is present. It takes time; the progress display shows the current work.',
    'Collect finished bottles from the output. You can leave the station while it works and return later.',
    'Bottled goods can be useful for selling and fulfilling requests. Read merchants and quest objectives to find where your produce is wanted.',
  ], illustrations: [{ itemKind: 'fermentation_cask', caption: 'Must → fermentation cask → bottled goods.' }] },
  { title: 'Preserving Barrel', entries: [
    'Open a placed preserving barrel with E and fill it with goods accepted by its processing slots.',
    'Use its batch action to begin preserving. The station shows the allowed batch size and progress; input must fit the same supported process.',
    'Preserved crops are food and trade goods. A barrel can also process supported hides into leather.',
    'Read the station buttons before collecting or cancelling a batch. Make pack space for finished goods and do not mix incompatible inputs.',
  ], illustrations: [{ itemKind: 'barrel', caption: 'Preserving barrel: load a supported batch, start it, then collect the result.' }] },
  { title: 'Building and homesteads', entries: [
    'Buy a homestead deed from Marlow. Each farmer can claim one; deeds cannot be dropped or sold.',
    'On the overworld, select the homestead deed, aim at a clear grass site and press F. A white footprint is valid; red means the site is blocked.',
    'The deed is used only when founding succeeds. Enter through your homestead marker and use its exit to return.',
    'Select a placeable from your pack, aim at a valid highlighted tile and press F. Buildings and stations need room and suitable ground.',
    'Furniture goes inside your home. Go in, select the piece, aim at a clear spot and press F. Wall pieces need a wall and small lamps need a tabletop.',
    'Press B or the hammer at home to furnish: place, move or pick up any piece from one list.',
    'Your estate includes a garden, residence and cellar. Home improvements add useful space. Use the player list to manage the visitor roles available at your homestead.',
  ], illustrations: [{ itemKind: 'workbench', caption: 'Place stations where you can reach them and work nearby.' }] },
  { title: 'Workshop', entries: [
    'In Workshop, place a Hand mill on your plot or in your mine.',
    'Select wood. Inspect the mill, use Deposit and Crank four times to unlock power.',
    'Set the back of a waterwheel in water. For steam, fuel a boiler beside water with coal. Fit the engine in front, facing the same way.',
    'Rotate parts to aim them. Drag a belt to see the cost. Release to build.',
  ] },
  { title: 'Farming', touchEntries: [
    'Select a hoe and tap grass to till a plot.',
    'Plant seeds, then water the soil. Rain helps. Winter pauses most crops.',
    'Harvest ripe crops to cook, preserve, sell or fill orders.',
  ], entries: [
    'Select a hoe and target grass to till a plot. Right-click tilled soil to restore grass when the plot is clear.',
    'Plant suitable seeds on your prepared soil, then water it with the watering can. Read seed descriptions and shops for what you can grow.',
    'Watch your crops as they grow and harvest them when ready. Rain helps water plots; winter pauses ordinary crop growth.',
    'Compost supports crop care. Crops can become food, preserving batches, merchant goods or village-order deliveries.',
    'Neighbouring soil joins into larger plots, so leave room to tend the garden and reach every crop.',
  ], illustrations: [{ itemKind: 'hoe', caption: 'Prepare soil, plant, water and harvest.' }, { itemKind: 'watering_can', caption: 'Water your growing plots.' }] },
  { title: 'Orchard', entries: [
    'Ripe fruit trees can be picked for fruit without chopping them down. After picking, a mature tree ripens again.',
    'Harvesting fruit can also yield a matching seed. Plant tree seeds on suitable grass or tilled ground and give the tree room to grow.',
    'An axe fells a tree for wood; a ripe tree also yields its fruit when felled. Keeping mature trees gives you a renewable orchard.',
    'Eat fruit, sell it, use it for requests, or take supported fruit to the press to begin cellar production.',
  ], illustrations: [{ itemKind: 'apple', caption: 'Fruit trees support a repeating harvest and cellar production.' }] },
  { title: 'Mining and cellars', entries: [
    'Use a pickaxe on a rock or ore vein. Ore veins take repeated work; harder deposits need a suitable mining tool.',
    'Mining yields stone, ore or fragments. The recipe guide shows available material patterns; furnaces process supported ore.',
    'Surface deposits become depleted and later return elsewhere, so explore for new places to mine.',
    'In your homestead cellar, select a pickaxe and target an exposed wall to excavate it. Clear walls to expand your useful underground space.',
    'Successful mining develops your Farming track, which includes the mining profession.',
  ], illustrations: [{ itemKind: 'pickaxe', caption: 'Mine surface deposits and excavate your cellar.' }] },
  { title: 'Fishing', entries: [
    'Select a fishing rod and target a nearby clear water tile. Fish shadows mark productive pools.',
    'Cast at a pool and wait for the fishing progress bar. There is no timing minigame: complete the cast to reel in your catch.',
    'Pools hold a limited number of catches and later appear elsewhere. Other farmers can use the same pools.',
    'Fish can be sold or cooked. Successful catches develop the Farming track.',
  ], illustrations: [{ itemKind: 'fishing_rod', caption: 'Find fish shadows, cast, wait and collect your catch.' }] },
  { title: 'Wildlife and animals', entries: [
    'Wildlife lives around its preferred habitats. Animals and birds settle at night; bees return to their hives.',
    'Some animals provide useful meat, hides or other goods. Read item and interaction hints to see what you can gather.',
    'Hives slowly gather honey. Learn Beekeeping to take honeycomb from them. Give wildlife room and pay attention to creatures that can hurt you.',
    'Horses provide travel rather than tool use; dismount when you want to gather, craft or enter an interior.',
  ] },
  { title: 'Weather and time', entries: [
    'Days, nights and seasons pass as you play. The time and weather display helps you plan work and travel.',
    'Rain waters crops and helps tree regrowth. Winter pauses ordinary crop growth, so plan supplies for the season.',
    'Daylight changes through the seasons. Wind moves trees, grass and leaves; clouds and rain can make the world darker.',
    'Carry a light for dark places. Equip a lantern or torch in the Off Hand slot and press F to switch it on or off.',
  ], illustrations: [{ itemKind: 'torch', caption: 'Carry light for nights, interiors and cellars.' }] },
  { title: 'Horses and travel', touchEntries: [
    'Tap E near a horse to ride. Tap Space to jump short freshwater gaps.',
    'Dismount to use tools or enter buildings and caves.',
    'Tap E at gates, doors and ferries. Check your destination before travelling.',
  ], entries: [
    'Use a horse to ride; only one player can mount it at a time. Riding is faster than walking.',
    'Space: jump while mounted. Horses can cross short freshwater gaps but cannot jump unsafe landings, cliffs, waterfalls or ocean.',
    'Tools and dropping items are unavailable while mounted. Dismount before entering tents, interiors, caves or underground spaces.',
    'Use nearby doors, gates, portals and travel interactions with E. Read a ferry or doorway prompt before choosing a destination.',
    'Press E at a fence gate to open or close it. Keep paths and entrances clear when placing things.',
  ] },
  { title: 'Lodestones', touchEntries: [
    'Stand at a sleeping lodestone and tap E. Stand still for three seconds and it wakes.',
    'Tap E at an awake stone and choose where to go. You need another stone that you have woken.',
    'A journey costs 1 to 3 Essence. You pay when you leave.',
    'Leave cargo and animals behind. At most two stacks of ore, wood or stone come along.',
  ], entries: [
    'Five old stones stand on the island. Press E at a sleeping one and stand still for three seconds to wake it. Every player wakes their own stones, and they stay awake.',
    'Press E at an awake stone and choose another that you have woken. No magic is needed.',
    'A journey costs Essence: 1 within a land, 2 to the next land and 3 to the furthest. You pay when you leave, so nothing is lost if you walk away.',
    'Magic carries you, your gear and at most two stacks of heavy goods such as ore, wood or stone. Barrels, chests, carts and animals stay behind.',
    'You cannot travel while mounted, in a trade, in a delve or within ten seconds of a fight. Wait two minutes between journeys.',
    'Undead sometimes drop Arcane Essence. The creatures of Cinderwake drop Ember Essence, which pays just as well.',
  ] },
  { title: 'Ways of light', touchEntries: [
    'Learn Hearth Recall and Blink in the Magic skills, then put them on your hotbar.',
    'Hearth Recall takes you to your own hearth. Stand still for eight seconds.',
    'Blink: tap its slot, then tap a place up to three tiles away.',
  ], entries: [
    'Hearth Recall (Magic 6) takes you to your own hearth from anywhere on the islands. Stand still for eight seconds; a step or a hit breaks it, and then it costs nothing. It rests for 20 minutes.',
    'Blink (Magic 14) moves you at once, up to three tiles, four at rank 2. It crosses a brook or a fallen tree, never a wall, a gate or a cliff, and only goes where you could also walk.',
    'The rules for lodestones count for Hearth Recall too: no fight in the last ten seconds, no delve, no cargo.',
  ] },
  { title: 'Boats and cargo', touchEntries: [
    'Select a boat on the hotbar. Aim at open water near shore and tap F to launch.',
    'Move close until Board Boat appears. Tap E to board. Use the thumb pad to steer.',
    'Tap the purse and choose Move to send a stack between your pack and the Cargo hold.',
    'Stop beside clear ground and tap E to step ashore.',
  ], entries: [
    'Select a boat on the hotbar. Aim at open water near shore and press F to launch.',
    'Approach until Board Boat appears. Press E to board and use the movement keys to steer.',
    'Press I aboard your boat. Shift-click a stack to move it between your pack and the Cargo hold.',
    'Stop beside clear ground and press E to step ashore.',
  ] },
  { title: 'Railway', entries: [
    'Open Railway on your plot or in your mine. Choose Track and lay a line.',
    'Place a Minecart on the track. Inspect it and choose Board, then Push.',
    'Brake beside clear ground, then choose Disembark.',
    'Add cars behind a locomotive. Use Add coal and Refill water, then Go.',
    'Inspect switches to set the route. Use Add stop to schedule a train.',
  ] },
  { title: 'Dialogue and trade', touchEntries: [
    'Tap E near a villager, then tap a reply.',
    'In shops, choose Buy or Sell, an item and a quantity. Check the price before confirming.',
    'In a player trade, review both offers. Changes require both players to confirm again.',
  ], entries: [
    'Press E near an NPC to talk. Read responses and choose with their buttons or the numbered conversation keys.',
    'In a shop, switch between Buy and Sell, choose an item and quantity, then confirm. Check the price and your available goods before committing.',
    'Shift-click quantity controls to change ten at once; Control-click jumps to the minimum or maximum.',
    'Coins are kept in your purse as gold, silver and bronze, rather than occupying inventory slots.',
    'Nearby players can trade goods and coins through a trade window. Review both offers before confirming; changing an offer requires confirmation again.',
  ] },
  { title: 'Quests and orders', entries: [
    'Talk to NPCs to find quests and useful requests. Open your Quest Log to see objectives, progress and rewards.',
    'Select a quest to inspect it, track it on screen or abandon it. Some quests become available after earlier tasks.',
    'Village orders are repeatable requests for useful farm and cellar goods. Deliver the requested goods to the appropriate merchant.',
    'Delivering a variety of goods reaches milestones that can teach special meal patterns. Read your progress and objectives to see what remains.',
    'Your Records chapter tracks activities over your character\'s lifetime and helps you see your progress.',
  ] },
  { title: 'Vitals and food', entries: [
    'Health measures how much harm you can take. Vigour powers effort such as sprinting and successful tool work; Hunger supports that effort.',
    'Food restores Hunger. Read an item\'s description before eating it; fruit and prepared foods can provide additional benefits.',
    'Select food and use its action to eat or drink it. Take breaks and carry provisions before a long gathering trip or expedition.',
    'Character shows your vitals, attributes and equipment. Gear and learned skills can affect your abilities; their descriptions explain their benefits.',
    'Losing all Health knocks you out. You keep your items, but you are Winded for 90 seconds and recover Vigour at half speed. Rest and prepare before returning to danger.',
    'A knockout inside a delve ends the run instead, and restores the vitals you had when you entered.',
  ] },
  { title: 'Skills and equipment', touchEntries: [
    'Tap the gear, then Skills. Choose Combat, Magic, Farming, Journeyman or Industry.',
    'Tap a skill in the tree or tap List to browse by name.',
    'Swipe up in the details to check the cost and requirements. Tap Learn to spend points.',
    'Tap your portrait to check gear and attributes.',
  ], entries: [
    'Combat, Magic, Farming, Journeyman and Industry each have their own levels and skill points.',
    'K opens Skills. Choose a track and read a node\'s effects, prerequisites and cost before learning a rank.',
    'P opens Character for appearance, equipment, attributes, vitals and experience. Equip gear only in its matching slot.',
    'Skills and equipment can improve gathering, travel, combat and estate work. Read any preview labels rather than assuming an unavailable effect is active.',
    'Records and your quest progress show what you have achieved; progression comes from doing things rather than waiting.',
  ] },
  { title: 'Combat and expeditions', touchEntries: [
    'Tap F to swing a melee weapon. With a bow and arrows, hold on your target and release to shoot.',
    'Tap R to dodge. Hold the shield button to block.',
    'Clearing a camp earns Combat experience. Make room in your pack for rewards.',
  ], entries: [
    'Hostile creatures live in danger regions and expeditions. There is no player-versus-player combat; prepare tools, weapons and provisions before entering danger.',
    'Select a melee weapon and use F to swing where you face. Hold the left mouse button with a bow to draw, then release toward your target.',
    'Bows need arrows in carried storage. Keep enough ammunition and check weapon durability before setting out.',
    'Clearing an outdoor camp grants Combat experience and saves its material rewards until collected. Press O to collect them; make pack space and retry if needed.',
    'Read enemy movement and attack warnings, avoid getting surrounded and recover between fights.',
  ] },
  { title: 'Magic', entries: [
    'Select Spark of Aether · Primer on the hotbar and press F to read it. You learn three spells, and each takes a free hotbar slot.',
    'Press the number of a spell, or click its slot. For Firebolt, click an enemy; for Summon Rain, click dry crops. Wisp Light is cast at once. Magic only works outdoors.',
    'Press the slot again to cancel a spell. The item you have selected stays selected.',
    'Casting needs an Ash Wand or Ash Staff in your main hand, hotbar or bag. You draw it by yourself; a staff also needs an empty off hand.',
    'In the inventory, drag spells between hotbar slots like items. Drag one outside the window to take it off; it stays under Spells. Hover a spell and press 1-0 to place it, or Q to take it off.',
    'A blue slot means too little Mana. A crossed slot means no staff or wand.',
    'Press F to read a Wisp Light Scroll. It works once and needs no staff, wand or training.',
    'Earn Magic experience by damaging enemies, watering dry crops and using Wisp Light with a staff or wand. Practice has daily limits.',
  ], touchEntries: [
    'Select Spark of Aether · Primer on the hotbar and tap F to read it. Your spells take free hotbar slots.',
    'Tap Firebolt, then an enemy. Tap Summon Rain, then dry crops. Wisp Light is cast at once. Tap the slot again to cancel.',
    'Carry an Ash Wand or Ash Staff anywhere on you. A staff also needs an empty off hand.',
    'Open the inventory and drag spells to and from the hotbar. Blue means too little Mana, a cross means no staff or wand. Magic only works outdoors.',
    'Earn Magic experience from hits, watering dry crops and casting Wisp Light with a staff or wand. Practice has daily limits.',
  ] },
  { title: 'Delves', entries: [
    'A Delve is a private run of twelve rooms. Go down when you are ready, win the room, take a boon and pick the next door. The signs say what waits behind each door.',
    'Boons last until the run ends. A guardian waits in rooms 4, 8 and 12. It gets up twice more; the marks beside its bar count that.',
    'Run-only items and boons do not leave the Delve. Your normal vitals and supplies return when you exit, rather than becoming expedition loot.',
    'A first complete victory teaches a lasting decorative keepsake pattern for your residence. The recipe book records that discovery.',
    'Enemies drop embers. The Cellar Trader sells boons for them, as many as you can pay. Embers go cold when the run ends.',
    'To leave a run early, open the menu and choose Exit delve.',
  ] },
];
