const quoteLibrary = [
  {
    text: 'Clarity comes from action, not thought.',
    author: 'Marie Forleo',
  },
  {
    text: 'Small disciplines repeated with consistency lead to great achievements.',
    author: 'John C. Maxwell',
  },
  {
    text: 'The secret of getting ahead is getting started.',
    author: 'Mark Twain',
  },
  {
    text: 'Simplicity is the ultimate sophistication.',
    author: 'Leonardo da Vinci',
  },
  {
    text: 'A year from now you may wish you had started today.',
    author: 'Karen Lamb',
  },
  {
    text: 'Focus is more often a decision to ignore than a decision to pursue.',
    author: 'Northline note',
  },
  {
    text: 'Momentum is built by the next honest step, not the perfect plan.',
    author: 'Northline note',
  },
  {
    text: 'You do not rise to the level of your goals. You fall to the level of your systems.',
    author: 'James Clear',
  },
  {
    text: 'We suffer more often in imagination than in reality.',
    author: 'Seneca',
  },
  {
    text: 'No man is free who is not master of himself.',
    author: 'Epictetus',
  },
  {
    text: 'Waste no more time arguing what a good man should be. Be one.',
    author: 'Marcus Aurelius',
  },
  {
    text: 'He who has a why to live can bear almost any how.',
    author: 'Friedrich Nietzsche',
  },
  {
    text: 'Well done is better than well said.',
    author: 'Benjamin Franklin',
  },
  {
    text: 'The best way out is always through.',
    author: 'Robert Frost',
  },
  {
    text: 'Do not pray for an easy life. Pray for the strength to endure a difficult one.',
    author: 'Bruce Lee',
  },
  {
    text: 'The impediment to action advances action. What stands in the way becomes the way.',
    author: 'Marcus Aurelius',
  },
  {
    text: 'If it is endurable, then endure it. Stop complaining.',
    author: 'Marcus Aurelius',
  },
  {
    text: 'First say to yourself what you would be, and then do what you have to do.',
    author: 'Epictetus',
  },
  {
    text: 'The greater the difficulty, the more glory in surmounting it.',
    author: 'Epictetus',
  },
  {
    text: 'No great thing is created suddenly.',
    author: 'Epictetus',
  },
  {
    text: 'If you want to improve, be content to be thought foolish and stupid.',
    author: 'Epictetus',
  },
  {
    text: 'Luck is what happens when preparation meets opportunity.',
    author: 'Seneca',
  },
  {
    text: 'The man who has anticipated the coming of troubles takes away their power when they arrive.',
    author: 'Seneca',
  },
  {
    text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.',
    author: 'Will Durant',
  },
  {
    text: 'Act as if what you do makes a difference. It does.',
    author: 'William James',
  },
  {
    text: 'Energy and persistence conquer all things.',
    author: 'Benjamin Franklin',
  },
  {
    text: 'The harder the conflict, the greater the triumph.',
    author: 'George Washington',
  },
  {
    text: 'Discipline is choosing what you want most over what you want now.',
    author: 'Northline note',
  },
  {
    text: 'Comfort is a slow thief.',
    author: 'Northline note',
  },
  {
    text: 'The work you avoid becomes the weight you carry.',
    author: 'Northline note',
  },
  {
    text: 'No one is coming to build your life for you.',
    author: 'Northline note',
  },
  {
    text: 'Every avoided problem becomes a quiet owner of your time.',
    author: 'Northline note',
  },
  {
    text: 'Your excuses are organized better than your goals.',
    author: 'Northline note',
  },
  {
    text: 'If you keep protecting your weaknesses, they become your limits.',
    author: 'Northline note',
  },
  {
    text: 'The version of you that survives hard things is not built gently.',
    author: 'Northline note',
  },
  {
    text: 'Pressure reveals what preparation already built.',
    author: 'Northline note',
  },
  {
    text: 'You cannot negotiate with the part of you that keeps quitting.',
    author: 'Northline note',
  },
  {
    text: 'Hard days count more because they are harder to fake.',
    author: 'Northline note',
  },
  {
    text: 'The standard is what you do when the mood is gone.',
    author: 'Northline note',
  },
  {
    text: 'Earn the next step.',
    author: 'Northline note',
  },
  {
    text: 'Less noise. More proof.',
    author: 'Northline note',
  },
  {
    text: 'Choose the hard clean thing.',
    author: 'Northline note',
  },
  {
    text: 'Make it real.',
    author: 'Northline note',
  },
  {
    text: 'Become undeniable.',
    author: 'Northline note',
  },
  {
    text: 'Build before you feel ready.',
    author: 'Northline note',
  },
  {
    text: 'A bad system will beat a good intention every time.',
    author: 'Northline note',
  },
  {
    text: 'If the same problem keeps happening, it is not a mistake anymore. It is a system.',
    author: 'Northline note',
  },
  {
    text: 'Reliability is built before anyone needs it.',
    author: 'Northline note',
  },
  {
    text: 'Do the boring thing well enough and the hard thing gets easier.',
    author: 'Northline note',
  },
  {
    text: 'The future gets built in the parts of the day no one sees.',
    author: 'Northline note',
  },
];

function getDayHash(date) {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()

  return year * 372 + month * 31 + day
}

export function getDailyQuote(date = new Date()) {
  const index = getDayHash(date) % quoteLibrary.length
  return quoteLibrary[index]
}

export { quoteLibrary }
