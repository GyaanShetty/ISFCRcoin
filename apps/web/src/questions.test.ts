import { expect, it } from 'vitest'
import { parseQuestions } from './questions'

it('reads questions typed as plain text, or as JSON', () => {
  expect(parseQuestions('What links blocks?\n* Hashes\nNames\n\n\nWho can move your coins?\n The faucet\n *You\n')).toEqual([
    { text: 'What links blocks?', choices: ['Hashes', 'Names'], answer: 0 },
    { text: 'Who can move your coins?', choices: ['The faucet', 'You'], answer: 1 },
  ])
  expect(parseQuestions('[{"text":"a","choices":["b","c"],"answer":1}]')[0].answer).toBe(1)
})

it('says which question is wrong and why', () => {
  expect(() => parseQuestions('Q1\n*a\nb\n\nQ2\na\nb')).toThrow(/Question 2 needs a star/)
  expect(() => parseQuestions('Only a question')).toThrow(/Question 1 needs at least two choices/)
})
