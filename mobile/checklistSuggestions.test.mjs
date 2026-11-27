import assert from 'node:assert/strict';
import test from 'node:test';
import { preparedScenarios, suggestionsFor } from './checklistSuggestions.ts';

const chemistry = ['Review chapter 4 notes', 'Do five practice problems', 'Review your mistakes'];
const math = ['Review class notes', 'Solve five practice problems', 'Check and correct your answers'];
const groceries = ['Review your grocery list', 'Head to the supermarket', 'Check your cart against the list before checkout'];
const barber = ['Pack your shampoo if you’re bringing it', 'Head to the barbershop', 'Get your haircut'];
const packing = ['Check the weather and make a packing list', 'Pack clothes and toiletries', 'Check your ID, charger, and essentials'];
const scenarios = [
  ['Study for chemistry', chemistry], ['Study for math', math], ['Shop for groceries', groceries],
  ['Go to the barbershop', barber], ['Pack for a trip', packing],
];

function labels(title, query = '', added = []) {
  return suggestionsFor(title, query, added).map(step => step.text);
}

test('the five canonical titles each offer three unchecked steps in the specified order', () => {
  assert.equal(preparedScenarios.length, 5);
  const ids = [];
  for (const [title, expected] of scenarios) {
    const steps = suggestionsFor(title, '');
    assert.deepEqual(steps.map(step => step.text), expected, title);
    assert.ok(steps.every(step => step.checked === false && step.id.trim()), title);
    ids.push(...steps.map(step => step.id));
  }
  assert.equal(new Set(ids).size, 15);
  assert.deepEqual(suggestionsFor('Study for chemistry', '').map(step => step.id),
    ['chemistry-notes', 'chemistry-problems', 'chemistry-mistakes']);
  assert.deepEqual(suggestionsFor('Study for math', '').map(step => step.id),
    ['math-notes', 'math-practice', 'math-corrections']);
});

test('study subjects still match complete words and everyday phrases tolerate case, spacing and punctuation', () => {
  for (const [title, expected] of [
    ['Prep for the CHEM quiz!', chemistry], ['Maths revision', math], ['MATHEMATICS:', math],
    ['Grocery shopping', groceries], ['  SHOP   FOR   GROCERIES!  ', groceries],
    ['Go to the barber shop', barber], ['Get a haircut!', barber], ['Pack for vacation', packing],
    ['To-do: pack-for-a-trip', packing],
  ]) assert.deepEqual(labels(title), expected, title);
});

test('generic words, near misses and unfinished title phrases keep manual entry available', () => {
  for (const title of ['', 'go', 'shop', 'trip', 'Plan a trip', 'Shop for gifts', 'Shop for groc',
    'Take a grocery shoppingcart back', 'Go to the barber shopper', 'Pack for a tripod',
    'Chemist appointment', 'Aftermath', 'Call Jordan']) {
    assert.deepEqual(labels(title), [], title);
  }
});

test('multiple explicit subjects have predictable catalog order with one copy of each suggestion', () => {
  assert.deepEqual(labels('Math and chemistry'), [...chemistry, ...math]);
  assert.deepEqual(labels('Get a haircut and shop for groceries'), [...groceries, ...barber]);
  assert.deepEqual(labels('Shop for groceries (grocery shopping)'), groceries);
});

test('New step can narrow a scenario by partial text and search across scenarios from a custom title', () => {
  assert.deepEqual(labels('Shop for groceries', 'CART'), [groceries[2]]);
  assert.deepEqual(labels('Pack for a trip', 'toi'), [packing[1]]);
  assert.deepEqual(labels('Go to the barbershop', 'charger'), []);
  assert.deepEqual(labels('Study for math', '...'), []);
  assert.deepEqual(labels('Weekend errands', '   chem  note'), [chemistry[0]]);
  assert.deepEqual(labels('Weekend errands', 'grocery shopping cart'), [groceries[2]]);
  assert.deepEqual(labels('Weekend errands', 'get a haircut'), barber);
  assert.deepEqual(labels('Weekend errands', 'pract'), [chemistry[1], math[1]]);
  assert.deepEqual(labels('Weekend errands', 'charger'), [packing[2]]);
});

test('selected and manually entered equivalents stay hidden while changing titles or wording', () => {
  const [first, , third] = suggestionsFor('Shop for groceries', '');
  const added = Object.freeze([
    Object.freeze({ ...first, text: 'Find my saved grocery list' }),
    Object.freeze({ id: 'manual', text: '  HEAD TO THE SUPERMARKET  ', checked: false }),
  ]);
  assert.deepEqual(suggestionsFor('Grocery shopping', '', added), [third]);
  assert.deepEqual(labels('Get a haircut', '', added), barber);
  const typed = { id: 'manual-shampoo', text: "Pack your shampoo if you're bringing it", checked: false };
  assert.deepEqual(labels('Get a haircut', '', [typed]), barber.slice(1));
  assert.deepEqual(suggestionsFor('Shop for groceries', '', added), [third]);
});
