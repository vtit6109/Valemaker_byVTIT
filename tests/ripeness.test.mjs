import test from 'node:test';
import assert from 'node:assert/strict';
import { ripenessMarker, ripenessSeconds, ripenessStatus, showRipenessMarker } from '../src/systems/farming/ripeness.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { getCrop } from '../src/systems/farming/data.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';

test('ký hiệu theo ngưỡng tiến độ và thời gian, chín được ưu tiên', () => {
  assert.equal(ripenessMarker(0.849, 31), 'unripe');
  assert.equal(ripenessMarker(0.85, 100), 'soon');
  assert.equal(ripenessMarker(0.1, 30), 'soon');
  assert.equal(ripenessMarker(1, 0), 'ripe');
});

test('thời gian còn lại tính tốc độ tưới, hoa và mùa cây ăn quả', () => {
  const epoch = 1800000000000, farm = new FarmState(epoch, 100000);
  farm.setTilled(0); farm.plantAt(0, 'cai_ngot', epoch);
  const duration = getCrop('cai_ngot').growthSeconds;
  assert.equal(ripenessSeconds(farm, 0, epoch), duration);
  farm.waterAt(0, epoch);
  assert.equal(ripenessSeconds(farm, 0, epoch), Math.ceil(duration / 2));
  farm.setTilled(1); farm.plantAt(1, 'cuc_suong', epoch);
  assert.equal(ripenessSeconds(farm, 1, epoch), 300);
  farm.setTilled(2); farm.plantAt(2, 'oi_mat', epoch);
  assert.equal(ripenessSeconds(farm, 2, epoch), SEASON_MS / 1000);
  assert.equal(ripenessSeconds(farm, 2, epoch + SEASON_MS), 0);
});


test('chỉ hiện ký hiệu cây hoang khi đủ cấp và khu đã mở', () => {
  assert.equal(showRipenessMarker(true, 1, 2, 0, 0), false);
  assert.equal(showRipenessMarker(true, 2, 2, 1, 0), false);
  assert.equal(showRipenessMarker(true, 2, 2, 1, 1), true);
  assert.equal(showRipenessMarker(false, 1, 2, 1, 0), true);
});

test('dòng trạng thái xử lý thời gian vô hạn và thời gian hữu hạn', () => {
  assert.equal(ripenessStatus(0, Infinity), 'Chờ mùa ra quả');
  assert.equal(ripenessStatus(0.5, 65), 'Chín sau 1:05');
  assert.equal(ripenessStatus(1, Infinity), 'Đã chín – thu hoạch được');
});
