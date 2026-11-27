import { freshChemistryChecklist, freshMathChecklist, type ChecklistStep } from './taskEngine.ts';

function preparedSteps(scenario: string, steps: readonly Pick<ChecklistStep, 'id' | 'text'>[]): ChecklistStep[] {
  return steps.map(({ id, text }) => ({ id: `${scenario}-${id}`, text, checked: false }));
}

export const preparedScenarios = [
  { subject: /\b(?:chemistry|chem)\b/, steps: preparedSteps('chemistry', freshChemistryChecklist()) },
  { subject: /\b(?:mathematics|maths?)\b/, steps: preparedSteps('math', freshMathChecklist()) },
  {
    subject: /\b(?:shop for groceries|grocery shopping)\b/,
    steps: preparedSteps('groceries', [
      { id: 'list', text: 'Review your grocery list' },
      { id: 'supermarket', text: 'Head to the supermarket' },
      { id: 'cart', text: 'Check your cart against the list before checkout' },
    ]),
  },
  {
    subject: /\b(?:go to the barber ?shop|get a haircut)\b/,
    steps: preparedSteps('barbershop', [
      { id: 'shampoo', text: 'Pack your shampoo if you’re bringing it' },
      { id: 'travel', text: 'Head to the barbershop' },
      { id: 'haircut', text: 'Get your haircut' },
    ]),
  },
  {
    subject: /\bpack for (?:a trip|vacation)\b/,
    steps: preparedSteps('packing', [
      { id: 'list', text: 'Check the weather and make a packing list' },
      { id: 'bag', text: 'Pack clothes and toiletries' },
      { id: 'essentials', text: 'Check your ID, charger, and essentials' },
    ]),
  },
];

function searchText(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ' ').trim();
}

function labelKey(text: string) {
  return text.trim().toLowerCase().replace(/’/g, "'");
}

export function suggestionsFor(title: string, query: string, added: readonly ChecklistStep[] = []) {
  const titleText = searchText(title);
  const queryText = searchText(query);
  if (query.trim() && !queryText) return [];
  const context = preparedScenarios.filter(({ subject }) => subject.test(titleText) || subject.test(queryText));
  if (!context.length && !queryText) return [];

  return (context.length ? context : preparedScenarios).flatMap(({ subject, steps }) => {
    // In "grocery shopping cart", the phrase selects the scenario and "cart" filters its steps.
    const terms = queryText.split(subject).join(' ').split(' ').filter(Boolean);
    return steps.filter(step => {
      const text = searchText(step.text);
      return terms.every(term => text.includes(term)) &&
        !added.some(row => row.id === step.id || labelKey(row.text) === labelKey(step.text));
    });
  });
}
