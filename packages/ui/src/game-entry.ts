/** Production retained UI entry. No Studio shell, lab fixtures or demo dispatch. */
export { GameUiRuntime, type GameUiHost, type GameUiPointerScope } from './game-host/runtime.js';
export { setUiFailureReporter } from './kit/runtime/failure-policy.js';
export { UiRoot } from './kit/runtime/root.js';
export { UiTextBridge } from './kit/runtime/text-bridge.js';
export type { UiRootPointer } from './kit/runtime/input.js';
export type { UiElement, UiElementKey, UiElementWheel } from './kit/runtime/element.js';
export { loadUiKitArt, type UiKitArt } from './kit/components/art.js';
export { uiFixed, uiOffset } from './kit/layout/box.js';

export { GameOnlinePlayers, type GameOnlinePlayersModel, type OnlinePlayerManagementRequest } from './game-host/online-players.js';

export { GameMarketStall, type GameMarketGood, type GameMarketModel, type GameMarketStack } from './game-host/market-stall.js';
export { GameVillageBoard, type GameBoardGroup, type GameBoardModel, type GameBoardRow } from './game-host/village-board.js';
export { GameFishBook, type GameFishBookRow } from './game-host/fish-book.js';
export type { GameBoardGifts } from './game-host/village-gifts.js';
export type { GameMailExpress, GameMailParcels, GameParcel, GameParcelStack } from './game-host/mail-parcels.js';
export { GameMail, type GameLetter, type GameLetterDraft, type GameMailModel, type GameMailOptions } from './game-host/mail.js';
export { GameCompany, type GameCompanyAction, type GameCompanyGroup, type GameCompanyRow } from './game-host/company.js';
export { tradeBenchPieces, TradeBenchWindow, type TradeBenchFacts } from './game-host/trade-bench.js';
export { GameWorkBoard, type UiWorkBoardModel, type UiWorkTab } from './game-host/work-board.js';
export type { UiWorkAction, UiWorkCart, UiWorkJob, UiWorkPlace, UiWorkSupper } from './kit/components/work-board.js';
export { GameFieldMap, type UiFieldMapModel, type UiFieldMapName } from './game-host/field-map.js';
export { GameFeedback, type GameFeedbackModel, type GameSkillNoticeScope } from './game-host/feedback.js';
export { showMemoryStones, type MemoryStoneView } from './item-durability.js';
export { GameDyeWindow, type GameDyeColour, type GameDyeModel, type GameDyePart, type GameDyePiece } from './game-host/dye-window.js';
export { FAR_LANDS, GameLodestoneWindow, type GameMemoryStone, type FarLandLook, type GameLodestoneModel, type GameLodestoneRow } from './game-host/lodestone-window.js';
export { GameLockWindow, type GameLockMetal, type GameLockModel } from './game-host/lock-window.js';
export { gameHudFramesTop, type GameHudMenu } from './game-host/hud.js';
export { paintDoorThread, paintPrivateBoard, paintPrivateLine, PRIVATE_BOARD, uiPrivateSignSize, type UiPrivateKind, type UiPrivateNoteModel, type UiPrivateSignModel } from './kit/components/private-sign.js';
export type { UiRoundMapMark } from './kit/components/round-map.js';
export { KeptPicture } from './kit/components/unit-frame.js';
export { paintUiBossPlate, uiBossPlateRect, type UiBossPlateModel } from './kit/components/boss-plate.js';
export { GameHelm } from './game-host/helm.js';
export type { UiHelmModel } from './kit/components/helm-game.js';
export { GameDockMenu, type GameDockModel, type GameDockPart, type GameDockPrice, type GameDockTile } from './game-host/dock-menu.js';
export { CAR_CARRIER, lookInside, type LookInside } from './pouches.js';
export { GameMachineWindow, UI_FREIGHT_SORT, UI_LOOK_ACTIONS, uiFreightSorts, UI_POWERED_ACTIONS, gameFreightPane, gameMachinePane, uiFreightCommand, uiPoweredCommand, type GameLookInside, type GameMachinePane, type UiFreightCommand, type UiFreightFacts, type UiMachineWorldPicture, type UiPoweredMachineFacts } from './game-host/machine-window.js';
export { GameSceneSkip } from './game-host/scene-skip.js';
