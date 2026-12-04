import { deepStrictEqual, strictEqual } from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AllCardsService, ReferenceCard } from '../src/public-api';

const allCards = new AllCardsService();
const cards: ReferenceCard[] = JSON.parse(readFileSync(join(__dirname, '../src/cards_short.json'), 'utf8'));
const oldRecruitArtIds = cards.filter((card) => /^CS2_101t[2-8]?$/.test(card.id)).map((card) => card.dbfId);
const cardsWithOldRecruitArt = cards.map((card) =>
	card.id === 'HERO_04bp' ? { ...card, relatedCardDbfIds: oldRecruitArtIds } : card,
);
allCards.initializeCardsDbFromCards(cardsWithOldRecruitArt);

const recruit = ['CS2_101t'];
const totems = ['AT_132_SHAMANa', 'AT_132_SHAMANc', 'AT_132_SHAMANd', 'CS2_050'];
const cases: readonly [string, readonly string[]][] = [
	['HERO_04bp', recruit],
	['CS2_101_H2', recruit],
	['HERO_04bp2', recruit],
	['HERO_04cfhp2', recruit],
	['HERO_03bp', ['CS2_082']],
	['CS2_083b_H1', ['CS2_082_H1']],
	['HERO_03bihp', ['CS2_082']],
	['HERO_03bp2', ['AT_132_ROGUEt']],
	['AT_132_ROGUE_H1', ['AT_132_ROGUEt']],
	['HERO_03chhp2', ['AT_132_ROGUEt']],
	['HERO_11bp', ['HERO_11bpt']],
	['HERO_11behp_necro', ['HERO_11bpt']],
	['HERO_11bp2', ['HERO_11bp2t']],
	['HERO_11cbp2', ['HERO_11bp2t']],
	['HERO_02bp', totems],
	['HERO_02buhp', totems],
	['HERO_02bp2', totems],
	['CS2_049_H1_AT_132', totems],
	['HERO_02cd_metahp2', totems],
	['HERO_08bp', []],
];

for (const [powerId, expected] of cases) {
	const power = allCards.getCard(powerId);
	strictEqual(power.id, powerId);
	const related = (power.relatedCardDbfIds ?? []).map((dbfId) => allCards.getCardFromDbfId(dbfId).id);
	deepStrictEqual(related.sort(), [...expected].sort(), powerId);
}

console.log('Hero power token checks passed.');
