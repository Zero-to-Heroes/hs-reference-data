import type { QuestPoolType } from '../enums/quest-pool-type';

export interface QuestsInfo {
	readonly quests: readonly QuestInfo[];
	readonly journeyQuests?: readonly JourneyQuestInfo[];
}

export interface JourneyQuestInfo {
	readonly id: number;
	readonly name: string;
	readonly goalRule: 'all' | 'any';
	readonly goals: readonly JourneyQuestGoal[];
}

export interface JourneyQuestGoal {
	readonly statId: number;
	readonly description: string;
	readonly quota: number;
}

export interface QuestInfo {
	readonly id: number;
	readonly questPoolType?: QuestPoolType;
	readonly rewardTrackType: number;
	readonly name: string;
	readonly description: string;
	readonly quota: number;
	readonly rewardTrackXp: number;
	readonly rewardListId: number;
}
