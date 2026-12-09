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

test('reads an unlabelled batch sticker', () => {
  const clean = 'ITE65F2620380 174AJS0122\n\n65A6QKEN\n\n164 cm LED Backlight TV';
  assert.deepEqual(parseLabelText(clean), { model: '65A6QKEN', serial: '3TE65F2620380174AJS0122' });
  const noisy = 'Ret ITE65F2620380 174AJS0122\nPE 164cm LED Backlight TV\n| = 6942351 424927';
  assert.equal(parseLabelText(noisy).serial, '3TE65F2620380174AJS0122');
});

test('does not mistake description text for a serial', () => {
  const text = '65A6QKEN\n164 cm LED Backlight TV\nCARTON SIZE 1649(L)x142(D)x1000(H)(mm)\n6942351 424927';
  assert.deepEqual(parseLabelText(text), { model: '65A6QKEN', serial: '' });
});

test('detects TV item names only', () => {
  assert.equal(isTvItem(' tv '), true);
  assert.equal(isTvItem('Television'), true);
  assert.equal(isTvItem('Fridge'), false);
});
