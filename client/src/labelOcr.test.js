import assert from 'node:assert/strict';
import test from 'node:test';
import { isTvItem, parseLabelText } from './labelOcr.js';

test('parses model and serial from a TV label', () => {
  const text = 'HISENSE\nModel: 55A6K\nS/N: 2301AB45678\nMade in China';
  assert.deepEqual(parseLabelText(text), { model: '55A6K', serial: '2301AB45678' });
});

test('parses values placed on the line after the label', () => {
  assert.deepEqual(parseLabelText('Model No.\n65U7K\nSerial Number\nXYZ123456789'), { model: '65U7K', serial: 'XYZ123456789' });
});

test('detects TV item names only', () => {
  assert.equal(isTvItem(' tv '), true);
  assert.equal(isTvItem('Television'), true);
  assert.equal(isTvItem('Fridge'), false);
});
