import test from 'node:test'
import assert from 'node:assert/strict'

import {
  compass,
  conditionFor,
  owmKind,
  parseTypedCoords,
  placeLabel,
  weatherApiKind,
  weekdayLabel,
  wmoKind,
} from '../src/renderer/lib/weatherSources.js'

test('conditionFor: texto, emoji e variante noturna', () => {
  const clear = conditionFor('clear', true)
  assert.equal(clear.condition, 'Céu limpo')
  assert.equal(clear.emoji, '☀️')
  assert.equal(clear.kind, 'clear')

  assert.equal(conditionFor('clear', false).emoji, '🌙')
  assert.equal(conditionFor('rain', false).emoji, '🌧️')

  const custom = conditionFor('few', true, '  Ensolarado  ')
  assert.equal(custom.condition, 'Ensolarado')
  assert.equal(custom.kind, 'few')

  const unknown = conditionFor('qualquer', true)
  assert.equal(unknown.kind, 'clouds')
  assert.equal(unknown.condition, 'Nublado')
})

test('códigos dos três provedores viram a mesma categoria', () => {
  assert.equal(wmoKind(0), 'clear')
  assert.equal(wmoKind(2), 'few')
  assert.equal(wmoKind(3), 'overcast')
  assert.equal(wmoKind(45), 'fog')
  assert.equal(wmoKind(53), 'drizzle')
  assert.equal(wmoKind(61), 'showers')
  assert.equal(wmoKind(63), 'rain')
  assert.equal(wmoKind(73), 'snow')
  assert.equal(wmoKind(95), 'storm')
  assert.equal(wmoKind(20), 'clouds')
  assert.equal(wmoKind(99), 'storm')

  assert.equal(owmKind(201), 'storm')
  assert.equal(owmKind(310), 'drizzle')
  assert.equal(owmKind(500), 'showers')
  assert.equal(owmKind(501), 'rain')
  assert.equal(owmKind(601), 'snow')
  assert.equal(owmKind(741), 'fog')
  assert.equal(owmKind(771), 'storm')
  assert.equal(owmKind(800), 'clear')
  assert.equal(owmKind(802), 'few')
  assert.equal(owmKind(803), 'clouds')
  assert.equal(owmKind(804), 'overcast')

  assert.equal(weatherApiKind(1000), 'clear')
  assert.equal(weatherApiKind(1003), 'few')
  assert.equal(weatherApiKind(1006), 'clouds')
  assert.equal(weatherApiKind(1009), 'overcast')
  assert.equal(weatherApiKind(1030), 'fog')
  assert.equal(weatherApiKind(1087), 'storm')
  assert.equal(weatherApiKind(1117), 'snow')
  assert.equal(weatherApiKind(1066), 'showers')
  assert.equal(weatherApiKind(1150), 'drizzle')
  assert.equal(weatherApiKind(1153), 'drizzle')
  assert.equal(weatherApiKind(1180), 'showers')
  assert.equal(weatherApiKind(1183), 'showers')
  assert.equal(weatherApiKind(1186), 'rain')
  assert.equal(weatherApiKind(1215), 'snow')
  assert.equal(weatherApiKind(1240), 'showers')
  assert.equal(weatherApiKind(1243), 'rain')
  assert.equal(weatherApiKind(1249), 'showers')
  assert.equal(weatherApiKind(1255), 'snow')
  assert.equal(weatherApiKind(1063), 'showers')
  assert.equal(weatherApiKind(9999), 'clouds')
})

test('placeLabel monta "Cidade · UF" a partir do Nominatim', () => {
  assert.equal(placeLabel({ address: { city: 'Itapevi', state_code: 'SP' } }), 'Itapevi · SP')
  assert.equal(placeLabel({ address: { town: 'Itapevi', 'ISO3166-2-lvl4': 'BR-SP' } }), 'Itapevi · SP')
  assert.equal(placeLabel({ address: { city: 'Itapevi', state: 'SP' } }, 'Itapevi'), 'Itapevi · SP')
  assert.equal(placeLabel({ address: { city: 'Itapevi' } }), 'Itapevi')
  assert.equal(placeLabel({ address: { village: 'Itapevi', state_code: 'Itapevi' } }), 'Itapevi')
  assert.equal(placeLabel({ name: 'Lugar' }, 'Outro'), 'Lugar')
  assert.equal(placeLabel({}, 'Outro'), 'Outro')
})

test('compass: rosa dos ventos em pt-BR', () => {
  assert.equal(compass(0), ' N')
  assert.equal(compass(45), ' NE')
  assert.equal(compass(90), ' L')
  assert.equal(compass(225), ' SO')
  assert.equal(compass(360), ' N')
  assert.equal(compass(-90), ' O')
  assert.equal(compass(null), '')
  assert.equal(compass(Number.NaN), '')
})

test('parseTypedCoords aceita "lat, lon" e recusa o resto', () => {
  assert.deepEqual(parseTypedCoords('-23.55, -46.93'), { lat: -23.55, lon: -46.93 })
  assert.deepEqual(parseTypedCoords('-23,55; -46,93'), { lat: -23.55, lon: -46.93 })
  assert.equal(parseTypedCoords('Itapevi, BR'), null)
  assert.equal(parseTypedCoords(''), null)
  assert.equal(parseTypedCoords('95, 10'), null)
  assert.equal(parseTypedCoords('10, 200'), null)
})

test('weekdayLabel: Hoje, Amanhã e o dia da semana', () => {
  const saturday = new Date('2026-12-26T12:00:00')
  assert.equal(weekdayLabel(saturday, 0), 'Hoje')
  assert.equal(weekdayLabel(saturday, 1), 'Amanhã')
  assert.match(weekdayLabel(saturday, 2), /^sáb/)
})
