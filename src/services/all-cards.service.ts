import { Sideboard } from '@firestone-hs/deckstrings';
import { CardIds } from '../card-ids';
import { ReferenceCard } from '../models/reference-cards/reference-card';
import {
	RELATED_CARDS_DATA,
	SILVER_HAND_RECRUIT_HERO_POWER_RELATED_CARDS,
} from '../models/reference-cards/related-cards-data';
import { GameFormat, GameTag, hasMechanic } from '../public-api';
import { CardsForDeckbuildingService } from './cards-for-deckbuilding.service';
import { fetchText } from './utils';

const MIRRORS = ['https://static.zerotoheroes.com/data/cards', 'https://static.firestoneapp.com/data/cards'];

export class AllCardsService {
	private cache: { [cardId: string]: ReferenceCard } = {};
	private cacheDbfId: { [cardDbfId: string]: ReferenceCard } = {};

	private deckbuilding: CardsForDeckbuildingService;

	constructor() {
		// We don't call it in the constructor because we want the app to be in control
		// of how they load the cards, and for it to be aware of when cards have been loaded
		// this.retrieveAllCards();
	}

	// We keep this synchronous because we ensure, in the game init pipeline, that loading cards
	// is the first thing we do
	public getCard(id: string | number, errorWhenUndefined = true): ReferenceCard {
		return this.cache[id] ?? this.cacheDbfId[id] ?? ({} as ReferenceCard);
	}

	public getMultipleCards(ids: (string | number)[]): ReferenceCard[] {
		return ids.map((id) => this.getCard(id));
	}

	/** @deprecated use getCard instead */
	public getCardFromDbfId(dbfId: number): ReferenceCard {
		return this.cacheDbfId[dbfId] ?? ({} as ReferenceCard);
	}

	/** @deprecated use getMultipleCards instead */
	public getCardsFromDbfIds(dbfIds: number[]): ReferenceCard[] {
		return dbfIds.map((dbfId) => this.getCardFromDbfId(dbfId));
	}

	public getCards(): ReferenceCard[] {
		return Object.values(this.cache);
	}

	public initializeCardsDbFromCards(allCards: readonly ReferenceCard[]) {
		this.cache = {};
		this.cacheDbfId = {};
		if (!allCards?.length) {
			console.error('[all-cards] cannot init with empty cards');
		} else {
			// console.log('[all-cards] retrieved all cards', allCards?.length);
			for (const card of allCards) {
				if (card.id) {
					this.cache[card.id] = card;
				}
				if (card.dbfId) {
					this.cacheDbfId[card.dbfId] = card;
				}
			}
			this.applyRelatedCardsData();
		}

		this.deckbuilding = new CardsForDeckbuildingService();
		this.deckbuilding.init(this);
	}

	public async initializeCardsDb(version = '', cardsFile = 'cards_enUS.gz.json'): Promise<void> {
		for (const mirror of MIRRORS) {
			try {
				const allCards = await this.loadCards(mirror, cardsFile, version);
				if (!!allCards?.length) {
					this.initializeCardsDbFromCards(allCards);
					return;
				}
			} catch (e) {
				console.error('[all-cards] could not load cards from mirror', mirror, e.message);
			}
		}
	}

	public getRootCardId(cardId: string): string {
		const card = this.getCard(cardId);
		const dbfId = card?.counterpartCards?.[0] ?? card?.deckDuplicateDbfId ?? card?.dbfId;
		return this.getCard(dbfId)?.id;
	}

	public normalizeDeckList(decklist: string): string {
		return this.deckbuilding.normalizeDeckList(decklist, this);
	}

	public normalizeSideboard(sideboard: Sideboard, format: GameFormat): Sideboard {
		return this.deckbuilding.normalizeSideboard(sideboard, format, this);
	}

	public getBaseCardDbfIdForDeckbuilding(cardIdOrDbfId: number | string, format: GameFormat): number {
		return this.deckbuilding.getBaseCardDbfIdForDeckbuilding(cardIdOrDbfId, format, this);
	}

	public getBaseCardIdForDeckbuilding(cardIdOrDbfId: number | string, format: GameFormat): string {
		return this.deckbuilding.getBaseCardIdForDeckbuilding(cardIdOrDbfId, format, this);
	}

	private async loadCards(baseUrl: string, cardsFile: string, version: string): Promise<readonly ReferenceCard[]> {
		const versionString = !!version?.length ? `?v=${version}` : '';
		const url = `${baseUrl}/${cardsFile}${versionString}`;
		// Throws if the host doesn't answer: the next mirror is then a better bet than its other files
		let cardsStr: string = await this.getCardsStr(url);
		if (!!cardsStr?.length && !cardsStr.startsWith('<')) {
			return JSON.parse(cardsStr) as readonly ReferenceCard[];
		}

		console.warn('[all-cards] could not load cards, defaulting to split');
		const numberOfSplits = 5;
		const result: ReferenceCard[] = [];
		try {
			for (let i = 0; i < numberOfSplits; i++) {
				const splitUrl = `${baseUrl}/split/${cardsFile}.${i}${versionString}`;
				console.log('[all-cards] loading split', splitUrl);
				cardsStr = await fetchText(splitUrl);
				if (!!cardsStr?.length && !cardsStr.startsWith('<')) {
					const splitCards: readonly ReferenceCard[] = JSON.parse(cardsStr);
					console.log('loaded split cards', splitCards?.length);
					result.push(...splitCards);
				} else {
					throw new Error(`Could not load split cards from ${splitUrl}`);
				}
			}
			if (!!result?.length) {
				return result;
			}
		} catch (e) {
			console.error('[all-cards] could not load split cards', e.message);
		}

		const urlNoAudio = `${baseUrl}/no_audio/${cardsFile}${versionString}`;
		console.warn('[all-cards] could not load cards, defaulting to no_audio', urlNoAudio);
		cardsStr = await fetchText(urlNoAudio);
		if (!!cardsStr?.length && !cardsStr.startsWith('<')) {
			return JSON.parse(cardsStr) as readonly ReferenceCard[];
		}
		return [];
	}

	private applyRelatedCardsData(): void {
		const allCardsList = this.getCards();
		for (const [sourceCardId, relatedEntries] of Object.entries(RELATED_CARDS_DATA)) {
			const card = this.cache[sourceCardId];
			if (!card?.dbfId) {
				continue;
			}
			const dbfIds: number[] = [];
			for (const entry of relatedEntries) {
				if (typeof entry === 'function') {
					for (const id of entry(allCardsList)) {
						const relatedCard = this.cache[id];
						if (relatedCard?.dbfId) {
							dbfIds.push(relatedCard.dbfId);
						}
					}
					continue;
				}
				const relatedCard = this.cache[entry];
				if (relatedCard?.dbfId) {
					dbfIds.push(relatedCard.dbfId);
				}
			}
			if (!dbfIds.length) {
				continue;
			}
			// Older card data can include every Recruit art variant for these hero powers.
			const relatedCardDbfIds =
				sourceCardId in SILVER_HAND_RECRUIT_HERO_POWER_RELATED_CARDS
					? dbfIds
					: [...(card.relatedCardDbfIds ?? []), ...dbfIds];
			const updated: ReferenceCard = { ...card, relatedCardDbfIds: [...new Set(relatedCardDbfIds)] };
			this.cache[sourceCardId] = updated;
			this.cacheDbfId[card.dbfId] = updated;
		}
	}

	protected async getCardsStr(url: string): Promise<string> {
		return await fetchText(url);
	}
}

// The spellstones are present in the AI decklist in their basic version
// However, if the AI plays the spellstone's upgraded version, we need to remove
// the basic one from the decklist
export const getBaseCardId = (cardId: string, allCards: AllCardsService): string => {
	if (!cardId) {
		return null;
	}

	switch (cardId) {
		// The spellstones
		case CardIds.LesserSpinelSpellstone_SpinelSpellstoneToken_TOY_825t:
		case CardIds.LesserSpinelSpellstone_GreaterSpinelSpellstoneToken_TOY_825t2:
			return CardIds.LesserSpinelSpellstone_TOY_825;
		case CardIds.LesserJasperSpellstone_JasperSpellstoneToken:
		case CardIds.LesserJasperSpellstone_GreaterJasperSpellstoneToken:
			return CardIds.LesserJasperSpellstone_CORE_LOOT_051;
		case CardIds.LesserEmeraldSpellstone_EmeraldSpellstoneToken:
		case CardIds.LesserEmeraldSpellstone_GreaterEmeraldSpellstoneToken:
			return CardIds.LesserEmeraldSpellstone_CORE_FB_Champs_LOOT_080;
		case CardIds.LesserDiamondSpellstone_DiamondSpellstoneToken:
		case CardIds.LesserDiamondSpellstone_GreaterDiamondSpellstoneToken:
			return CardIds.LesserDiamondSpellstone_CORE_LOOT_507;
		case CardIds.LesserAmethystSpellstone_AmethystSpellstoneToken:
		case CardIds.LesserAmethystSpellstone_GreaterAmethystSpellstoneToken:
			return CardIds.LesserAmethystSpellstone_CORE_LOOT_043;
		case CardIds.LesserOpalSpellstone_OpalSpellstoneToken_TOY_645t:
		case CardIds.LesserOpalSpellstone_GreaterOpalSpellstoneToken_TOY_645t1:
			return CardIds.LesserOpalSpellstone_TOY_645;
		case 'LOOT_103t1':
		case 'LOOT_103t2':
			return 'LOOT_103';
		case 'LOOT_043t2':
		case 'LOOT_043t3':
			return 'LOOT_043';
		case 'LOOT_051t1':
		case 'LOOT_051t2':
			return 'LOOT_051';
		case 'LOOT_064t1':
		case 'LOOT_064t2':
			return 'LOOT_064';
		case 'LOOT_080t2':
		case 'LOOT_080t3':
			return 'LOOT_080';
		case 'LOOT_091t1':
		case 'LOOT_091t2':
			return 'LOOT_091';
		case 'LOOT_203t2':
		case 'LOOT_203t3':
			return 'LOOT_203';
		case 'LOOT_503t':
		case 'LOOT_503t2':
			return 'LOOT_503';
		case 'LOOT_507t':
		case 'LOOT_507t2':
			return 'LOOT_507';
		case 'FB_Champs_LOOT_080t2':
		case 'FB_Champs_LOOT_080t3':
			return 'FB_Champs_LOOT_080';

		// The "unidentified" spells
		case 'LOOT_278t1':
			return 'LOOT_278';
		case 'LOOT_278t2':
			return 'LOOT_278';
		case 'LOOT_278t3':
			return 'LOOT_278';
		case 'LOOT_278t4':
			return 'LOOT_278';
		case 'LOOT_285t':
			return 'LOOT_285';
		case 'LOOT_285t2':
			return 'LOOT_285';
		case 'LOOT_285t3':
			return 'LOOT_285';
		case 'LOOT_285t4':
			return 'LOOT_285';
		case 'LOOT_286t1':
			return 'LOOT_286';
		case 'LOOT_286t2':
			return 'LOOT_286';
		case 'LOOT_286t3':
			return 'LOOT_286';
		case 'LOOT_286t4':
			return 'LOOT_286';
		case 'DAL_366t1':
			return 'DAL_366';
		case 'DAL_366t2':
			return 'DAL_366';
		case 'DAL_366t3':
			return 'DAL_366';
		case 'DAL_366t4':
			return 'DAL_366';
		// Galakrond
		case CardIds.GalakrondTheTempest_GalakrondTheApocalypseToken:
		case CardIds.GalakrondTheTempest_GalakrondAzerothsEndToken:
			return CardIds.GalakrondTheTempest;
		case CardIds.GalakrondTheWretched_GalakrondTheApocalypseToken:
		case CardIds.GalakrondTheWretched_GalakrondAzerothsEndToken:
			return CardIds.GalakrondTheWretched;
		case CardIds.GalakrondTheUnspeakable_GalakrondTheApocalypseToken:
		case CardIds.GalakrondTheUnspeakable_GalakrondAzerothsEndToken:
			return CardIds.GalakrondTheUnspeakable;
		case CardIds.GalakrondTheNightmare_GalakrondTheApocalypseToken:
		case CardIds.GalakrondTheNightmare_GalakrondAzerothsEndToken:
			return CardIds.GalakrondTheNightmare;
		case CardIds.GalakrondTheUnbreakable_GalakrondTheApocalypseToken:
		case CardIds.GalakrondTheUnbreakable_GalakrondAzerothsEndToken:
			return CardIds.GalakrondTheUnbreakable;
		// Corrupted
		case 'DMF_054t':
			return 'DMF_054';
		case 'DMF_061t':
			return 'DMF_061';
		case 'DMF_064t':
			return 'DMF_064';
		case 'DMF_073t':
			return 'DMF_073';
		case 'DMF_078t':
			return 'DMF_078';
		case 'DMF_080t':
			return 'DMF_080';
		case 'DMF_082t':
			return 'DMF_082';
		case 'DMF_083t':
			return 'DMF_083';
		case 'DMF_090t':
			return 'DMF_090';
		case 'DMF_101t':
			return 'DMF_101';
		case 'DMF_105t':
			return 'DMF_105';
		case 'DMF_117t':
			return 'DMF_117';
		case 'DMF_117t2':
			return 'DMF_117';
		case 'DMF_118t':
			return 'DMF_118';
		case 'DMF_124t':
			return 'DMF_124';
		case 'DMF_163t':
			return 'DMF_163';
		case 'DMF_174t':
			return 'DMF_174';
		case 'DMF_184t':
			return 'DMF_184';
		case 'DMF_186a':
			return 'DMF_186';
		case 'DMF_244t':
			return 'DMF_244';
		case 'DMF_247t':
			return 'DMF_247';
		case 'DMF_248t':
			return 'DMF_248';
		case 'DMF_517a':
			return 'DMF_517';
		case 'DMF_526a':
			return 'DMF_526';
		case 'DMF_701t':
			return 'DMF_701';
		case 'DMF_703t':
			return 'DMF_703';
		case 'DMF_730t':
			return 'DMF_730';
		case 'DMF_526a':
			return 'DMF_526';
		case CardIds.DreamingDrake_DreamingDrakeToken:
			return CardIds.DreamingDrake;
		case CardIds.LibramOfJudgment_LibramOfJudgmentToken:
			return CardIds.LibramOfJudgment;
		case CardIds.LuckysoulHoarder_LuckysoulHoarderToken:
			return CardIds.LuckysoulHoarder;
		case CardIds.NitroboostPoison_NitroboostPoisonToken:
			return CardIds.NitroboostPoison;
		// The "improve during run" cards in Duels
		// Upgradable ranked spells
		case CardIds.TameBeastRank1_TameBeastRank2Token:
		case CardIds.TameBeastRank1_TameBeastRank3Token:
			return CardIds.TameBeastRank1;
		case CardIds.ChainLightningRank1_ChainLightningRank2Token:
		case CardIds.ChainLightningRank1_ChainLightningRank3Token:
			return CardIds.ChainLightningRank1;
		case CardIds.FlurryRank1_FlurryRank2Token:
		case CardIds.FlurryRank1_FlurryRank3Token:
			return CardIds.FlurryRank1;
		case CardIds.CondemnRank1_CondemnRank2Token:
		case CardIds.CondemnRank1_CondemnRank3Token:
			return CardIds.CondemnRank1;
		case CardIds.WickedStabRank1_WickedStabRank2Token:
		case CardIds.WickedStabRank1_WickedStabRank3Token:
			return CardIds.WickedStabRank1;
		case CardIds.LivingSeedRank1_LivingSeedRank2Token:
		case CardIds.LivingSeedRank1_LivingSeedRank3Token:
			return CardIds.LivingSeedRank1;
		case CardIds.ConvictionRank1_ConvictionRank2Token:
		case CardIds.ConvictionRank1_ConvictionRank3Token:
			return CardIds.ConvictionRank1;
		case CardIds.ConditioningRank1_ConditioningRank2Token:
		case CardIds.ConditioningRank1_ConditioningRank3Token:
			return CardIds.ConditioningRank1;
		case CardIds.FuryRank1_FuryRank2Token:
		case CardIds.FuryRank1_FuryRank3Token:
			return CardIds.FuryRank1;
		case CardIds.ImpSwarmRank1_ImpSwarmRank2Token:
		case CardIds.ImpSwarmRank1_ImpSwarmRank3Token:
			return CardIds.ImpSwarmRank1;

		// Infused
		case CardIds.MischievousImp_MischievousImpToken:
			return CardIds.MischievousImp;
		case CardIds.ImpKingRafaam_ImpKingRafaamToken:
			return CardIds.ImpKingRafaam_REV_789;
		case CardIds.StonebornAccuser_StonebornAccuserToken:
			return CardIds.StonebornAccuser;
		case CardIds.Murlocula_MurloculaToken:
			return CardIds.Murlocula;
		case CardIds.FamishedFool_FamishedFoolToken:
			return CardIds.FamishedFool;
		case CardIds.SinfueledGolem_SinfueledGolemToken:
			return CardIds.SinfueledGolem;
		case CardIds.InsatiableDevourer_InsatiableDevourerToken:
			return CardIds.InsatiableDevourer;
		case CardIds.SireDenathrius_SireDenathriusToken:
			return CardIds.SireDenathrius_REV_906;
		case CardIds.PriestOfTheDeceased_PriestOfTheDeceasedToken:
			return CardIds.PriestOfTheDeceased;
		case CardIds.ArtificerXymox_ArtificerXymoxToken:
			return CardIds.ArtificerXymox_REV_937;
		case CardIds.BuffetBiggun_BuffetBiggunToken:
			return CardIds.BuffetBiggun;
		case CardIds.ImbuedAxe_ImbuedAxeToken:
			return CardIds.ImbuedAxe;
		case CardIds.CleanTheScene_CleanTheSceneToken:
			return CardIds.CleanTheScene;
		case CardIds.ConvincingDisguise_ConvincingDisguiseToken:
			return CardIds.ConvincingDisguise;
		case CardIds.PlotOfSin_PlotOfSinToken:
			return CardIds.PlotOfSin;
		case CardIds.AllFelBreaksLoose_AllFelBreaksLooseToken:
			return CardIds.AllFelBreaksLoose;
		case CardIds.Shadehound_ShadehoundToken:
			return CardIds.Shadehound;
		case CardIds.TotemicEvidence_TotemicEvidenceToken:
			return CardIds.TotemicEvidence;
		case CardIds.SylvanasTheAccused_SylvanasTheAccusedToken:
			return CardIds.SylvanasTheAccused;

		// Remixed
		case CardIds.RemixedDispenseOBot_ChillingDispenseOBotToken:
		case CardIds.RemixedDispenseOBot_MerchDispenseOBotToken:
		case CardIds.RemixedDispenseOBot_MoneyDispenseOBotToken:
		case CardIds.RemixedDispenseOBot_MysteryDispenseOBotToken:
			return CardIds.RemixedDispenseOBot;
		case CardIds.RemixedRhapsody_AngstyRhapsodyToken:
		case CardIds.RemixedRhapsody_ResoundingRhapsodyToken:
		case CardIds.RemixedRhapsody_EmotionalRhapsodyToken:
		case CardIds.RemixedRhapsody_WailingRhapsodyToken:
			return CardIds.RemixedRhapsody;
		case CardIds.RemixedTotemcarver_LoudTotemcarverToken:
		case CardIds.RemixedTotemcarver_BluesyTotemcarverToken:
		case CardIds.RemixedTotemcarver_BlazingTotemcarverToken:
		case CardIds.RemixedTotemcarver_KaraokeTotemcarverToken:
			return CardIds.RemixedTotemcarver;
		case CardIds.RemixedMusician_CathedralMusicianToken:
		case CardIds.RemixedMusician_TropicalMusicianToken:
		case CardIds.RemixedMusician_RomanticMusicianToken:
		case CardIds.RemixedMusician_NoiseMusicianToken:
			return CardIds.RemixedMusician;
		case CardIds.RemixedTuningFork_SharpenedTuningForkToken:
		case CardIds.RemixedTuningFork_ReinforcedTuningForkToken:
		case CardIds.RemixedTuningFork_CurvedTuningForkToken:
		case CardIds.RemixedTuningFork_BackupTuningForkToken:
			return CardIds.RemixedTuningFork;
		// Forged
		case CardIds.BellowingFlames_BellowingFlamesToken:
			return CardIds.BellowingFlames;
		case CardIds.ChampionOfStorms_StormCycloneToken_TTN_801t2:
			return CardIds.ChampionOfStorms_StormCycloneToken_TTN_801t1;
		case CardIds.CreationProtocol_CreationProtocolToken:
			return CardIds.CreationProtocol;
		case CardIds.DiscipleOfSargeras_DiscipleOfSargerasToken:
			return CardIds.DiscipleOfSargeras;
		case CardIds.EmbraceOfNature_EmbraceOfNatureToken:
			return CardIds.EmbraceOfNature;
		case CardIds.Eulogizer_EulogizerToken:
			return CardIds.Eulogizer;
		case CardIds.LabConstructor_LabConstructorToken:
			return CardIds.LabConstructor;
		case CardIds.MechagnomeGuide_MechagnomeGuideToken:
			return CardIds.MechagnomeGuide;
		case CardIds.MoltenRune_MoltenRuneToken:
			return CardIds.MoltenRune;
		case CardIds.StormGiant_StormGiantToken:
			return CardIds.StormGiant;
		case CardIds.TitanforgedTraps_TitanforgedTrapsToken:
			return CardIds.TitanforgedTraps;
		case CardIds.TyrsTears_TyrsTearsToken:
			return CardIds.TyrsTears;
		case CardIds.WatcherOfTheSun_WatcherOfTheSunToken:
			return CardIds.WatcherOfTheSun;
		case CardIds.WeightOfTheWorld_WeightOfTheWorldToken:
			return CardIds.WeightOfTheWorld;
		case CardIds.Xb488Disposalbot_Xb488DisposalbotToken:
			return CardIds.Xb488Disposalbot;
		case CardIds.MuscleOTron_MuscleOTronToken_YOG_525t:
			return CardIds.MuscleOTron_YOG_525;
		case CardIds.Sanitize_SanitizeToken_YOG_502t:
			return CardIds.Sanitize_YOG_502;
		// Bonus effect
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t1:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t2:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t3:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t4:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t5:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t6:
		case CardIds.FromTheScrapheap_SparkbotToken_TTN_719t7:
			return CardIds.DroneDeconstructor;
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t1:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t2:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t3:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t4:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t5:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t6:
		case CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t7:
			return CardIds.ElementalInspiration_PrimordialVortexToken_TTN_480t;
		// Transforms in hand
		case CardIds.ForestSeedlings_ForestBlossomsToken:
			return CardIds.ForestSeedlings;
		case CardIds.FrostLotusSeedling_FrostLotusBlossomToken:
			return CardIds.FrostLotusSeedling;
		case CardIds.UngoroBrochure_DalaranBrochureToken_WORK_050t:
			return CardIds.UngoroBrochure_WORK_050;
		case CardIds.SilvermoonBrochure_GilneasBrochureToken_WORK_017t:
			return CardIds.SilvermoonBrochure_WORK_017;
		case CardIds.IcecrownBrochure_BlackrockBrochureToken_WORK_030t:
			return CardIds.IcecrownBrochure_WORK_030;
		case CardIds.SiegeTank_SiegeTankDeployedToken_SC_413t:
			return CardIds.SiegeTank_SC_413;
		case CardIds.Hellion_HellbatToken_SC_412t:
			return CardIds.Hellion_SC_412;
		case CardIds.Thor_ThorExplosivePayloadToken_SC_414t:
			return CardIds.Thor_SC_414;
		case CardIds.WishOfTheNewMoon_WishOfTheFullMoonToken_EDR_460t:
			return CardIds.WishOfTheNewMoon_EDR_460;
		case CardIds.RitualOfTheNewMoon_RitualOfTheFullMoonToken_EDR_461t:
			return CardIds.RitualOfTheNewMoon_EDR_461;
		case CardIds.MoltenGoldElemental_JAIL_801t:
			return CardIds.MoltenGold_JAIL_801;
		case CardIds.FrostshatterElemental_JAIL_803t:
			return CardIds.Frostshatter_JAIL_803;
		case CardIds.StormfuryElemental_JAIL_805t:
			return CardIds.Stormfury_JAIL_805;
	}

	// Transfer Student should be handled on a case by case basis
	if (cardId.startsWith(CardIds.TransferStudent)) {
		return CardIds.TransferStudent;
	}
	if (cardId.startsWith(CardIds.ZilliaxDeluxe3000_TOY_330)) {
		return CardIds.ZilliaxDeluxe3000_TOY_330;
	}
	const refCard = allCards.getCard(cardId);
	if (hasMechanic(refCard, GameTag.SHATTERED)) {
		// Shattered cards have an id like CATA_134t or CATA_134t2, we need to get the base card id,
		// which is CATA_134
		const baseCardId = cardId.replace(/t\d*$/, '');
		if (baseCardId !== cardId) {
			return baseCardId;
		}
	}

	return cardId;
};
