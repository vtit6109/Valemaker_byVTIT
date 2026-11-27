// T-061: test cắt đoạn src/game/main.js rồi eval – các đoạn đó gọi audio/SFX/ANIMAL_CALL/TOOL_SFX (biến cấp module).
// Đặt bản giả im lặng lên globalThis để code eval tìm thấy; ghi lại lần gọi nếu test cần kiểm.
import { SFX, ANIMAL_CALL } from '../../src/audio/sfxKeys.ts';

export const audioCalls = [];
const record = name => (...args) => { audioCalls.push([name, ...args]); };
globalThis.audio = { play: record('play'), playAt: record('playAt'), playGroup: record('playGroup'), toggleMute: () => false };
globalThis.SFX = SFX;
globalThis.ANIMAL_CALL = ANIMAL_CALL;
globalThis.TOOL_SFX = {};
