import type { AiCount } from './ai';

export type TileKey = 'Lighting' | 'Switches & controls' | 'Receptacles' | 'Data & low voltage' | 'Equipment & connections';

const RECEPTACLE = /\b(recept\w*|outlets?|gfc?i|duplex|quad(ruplex)?)\b/i;
const SWITCH = /\b(switch(es)?|dimmers?|occupancy|vacancy|photocells?|(motion|daylight) sensors?)\b/i;
const FIXTURE = /\b(fixtures?|luminaires?|troffers?|downlights?|sconces?|with)\b|w\//i;

/**
 * The overview tile a counted device belongs to. The AI answers with the tile names, but older plans and
 * the plan counter group devices by discipline ("Power", "Low voltage", "Lighting"), so those are sorted
 * by the device name. Anything unknown is shown under equipment, so no device is lost from the totals.
 */
export function tileOf({ category, item }: Pick<AiCount, 'category' | 'item'>): TileKey {
  const c = category ?? '';
  const name = item ?? '';
  if (/data|low.?volt|telecom|communication/i.test(c)) return 'Data & low voltage';
  if (/switch|control/i.test(c)) return 'Switches & controls';
  if (/recept|outlet/i.test(c)) return 'Receptacles';
  if (/light/i.test(c)) return SWITCH.test(name) && !FIXTURE.test(name) ? 'Switches & controls' : 'Lighting';
  if (/^power$/i.test(c.trim()) && RECEPTACLE.test(name)) return 'Receptacles';
  return 'Equipment & connections';
}
