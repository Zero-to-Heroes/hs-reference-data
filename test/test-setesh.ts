// Setesh converts Armor into a Taunt Steel Golem after two turns, sharing Forge of Origination's token.
import { deepStrictEqual } from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AllCardsService, CardIds } from '../src/public-api';

const cards = new AllCardsService();
cards.initializeCardsDbFromCards(JSON.parse(readFileSync(join(__dirname, '../src/cards_short.json'), 'utf8')));
const golem = cards.getCard(CardIds.ForgeOfOrigination_SteelGolemToken_BE_561t);
for (const source of [CardIds.Setesh_BE_557, CardIds.ForgeOfOrigination_BE_561]) {
	deepStrictEqual(cards.getCard(source).relatedCardDbfIds, [golem.dbfId], source);
}
