import test from 'node:test'
import assert from 'node:assert/strict'

import {
  COLOR_FORMATS,
  clampByte,
  colorFromBytes,
  formatColor,
  hexToRgb,
  measurement,
  rgbToHex,
  rulerLabel,
  toHex,
  toHslText,
  toRgbText,
} from '../src/renderer/lib/colorTools.js'

test('hexToRgb e rgbToHex: ida e volta', () => {
  assert.deepEqual(hexToRgb('#FF8000'), { r: 1, g: 128 / 255, b: 0 })
  assert.deepEqual(hexToRgb('00ff00'), { r: 0, g: 1, b: 0 })
  assert.equal(hexToRgb('#FFF'), null)
  assert.equal(hexToRgb('xyz'), null)
  assert.equal(hexToRgb(null), null)

  assert.equal(rgbToHex(255, 128, 0), '#FF8000')
  assert.equal(rgbToHex(-10, 300, 15.4), '#00FF0F')
  assert.equal(toHex({ r: 0, g: 0, b: 0 }), '#000000')
  assert.equal(toHex({ r: 1, g: 1, b: 1 }), '#FFFFFF')
  assert.equal(toHex(null), '#000000')
})

test('clampByte e colorFromBytes', () => {
  assert.equal(clampByte(300), 255)
  assert.equal(clampByte(-5), 0)
  assert.equal(clampByte('abc'), 0)
  assert.equal(clampByte(12.6), 13)

  const color = colorFromBytes(255, 128, 0)
  assert.deepEqual(color, { r: 1, g: 128 / 255, b: 0 })
  assert.equal(toHex(color), '#FF8000')
})

test('formatColor: hex, RGB e HSL', () => {
  assert.deepEqual(COLOR_FORMATS.map((format) => format.id), ['hex', 'rgb', 'hsl'])

  const red = { r: 1, g: 0, b: 0 }
  assert.equal(formatColor(red, 'hex'), '#FF0000')
  assert.equal(formatColor(red, 'rgb'), 'rgb(255, 0, 0)')
  assert.equal(formatColor(red, 'hsl'), 'hsl(0, 100%, 50%)')
  assert.equal(formatColor(red, 'outro'), '#FF0000')

  const white = { r: 1, g: 1, b: 1 }
  assert.equal(toRgbText(white), 'rgb(255, 255, 255)')
  assert.equal(toHslText(white), 'hsl(0, 0%, 100%)')
  assert.equal(toHslText({ r: 0, g: 0, b: 0 }), 'hsl(0, 0%, 0%)')

  assert.equal(toHslText({ r: 0, g: 0, b: 1 }), 'hsl(240, 100%, 50%)')
  assert.equal(toHslText({ r: 128 / 255, g: 128 / 255, b: 128 / 255 }), 'hsl(0, 0%, 50%)')
  assert.equal(toHslText({ r: 1, g: 128 / 255, b: 0 }), 'hsl(30, 100%, 50%)')
})

test('measurement e rulerLabel', () => {
  assert.deepEqual(measurement(null, [1, 1]), { dx: 0, dy: 0, distance: 0 })
  assert.deepEqual(measurement([10, 10], [13, 14]), { dx: 3, dy: 4, distance: 5 })
  assert.deepEqual(measurement([10, 10], [10, 10]), { dx: 0, dy: 0, distance: 0 })

  assert.equal(rulerLabel([10, 10], [13, 14]), '3 × 4 px · 5 px')
  assert.equal(rulerLabel([10, 10], [10, 20]), '10 px · 10 px')
  assert.equal(rulerLabel([10, 10], [20, 10]), '10 × 0 px · 10 px')
  assert.equal(rulerLabel([10, 10], [10, 10]), '')
  assert.equal(rulerLabel(null, [1, 1]), '')
})
