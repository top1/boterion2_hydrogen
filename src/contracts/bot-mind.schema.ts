import { z } from "zod";

export const SpeechTierSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export type SpeechTier = z.infer<typeof SpeechTierSchema>;

export const BotTraitsSchema = z.object({
  caution: z.number().min(0).max(100),
  trustInBoy: z.number().min(0).max(100),
  curiosity: z.number().min(0).max(100),
});
export type BotTraits = z.infer<typeof BotTraitsSchema>;

export const BotMindStateSchema = z.object({
  speechTier: SpeechTierSchema,
  traits: BotTraitsSchema,
  memoryLog: z.array(z.string().min(1)).max(5),
});
export type BotMindState = z.infer<typeof BotMindStateSchema>;

export const PatchSuggestionSchema = z.object({
  title: z.string().min(1).max(80),
  reason: z.string().min(1).max(240),
  suggestedInstruction: z.string().min(1).max(320),
});
export type PatchSuggestion = z.infer<typeof PatchSuggestionSchema>;

export const MorningReportSchema = z.object({
  reportText: z
    .string()
    .min(1)
    .refine((text) => text.trim().split(/\s+/).length <= 120, {
      message: "reportText darf maximal 120 Wörter enthalten",
    }),
  patchSuggestions: z.array(PatchSuggestionSchema).min(1).max(2),
  memoryEntry: z.string().min(1).max(240),
});
export type MorningReport = z.infer<typeof MorningReportSchema>;

export const INITIAL_BOT_MIND_STATE: BotMindState = {
  speechTier: 1,
  traits: {
    caution: 40,
    trustInBoy: 50,
    curiosity: 45,
  },
  memoryLog: [],
};
