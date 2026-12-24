import { ValidationError } from '../../shared/errors.js';

const SEXUAL = /\b(pant(y|ies)|underwear|lingerie|thong|bras?|bragas?|tangas?|sujetador|ropa interior|upskirt|cleavage|nud(e|ity)|naked|topless|desnud[oa]s?|nipples?|pezones|sexual(ly|ized)?|sexy|erotic[oa]?|er[oó]tic[oa]s?|nsfw|hentai|ecchi)\b/i;
const MINOR = /\b(school(girl|boy|kid)s?|school uniform|(high|middle|elementary) school(er)?s?|classroom|students?|child(ren)?|kids?|minors?|underage|teen(age|ager|agers|s)?|preteens?|little (girl|boy)s?|loli|shota|colegial(a|as|es)?|alumn[oa]s?|uniforme escolar|ni[ñn][oa]s?|menor(es)? de edad|adolescentes?|(?:[1-9]|1[0-7])[- ]?(years?[- ]?old|yo|años))\b/i;

/** Contenido sexual con menores o con personajes en contexto escolar. */
export const sexualizesMinors = (text: string) => SEXUAL.test(text) && MINOR.test(text);

export function assertNoSexualizedMinors(text: string): void {
  if (sexualizesMinors(text)) {
    throw new ValidationError('No se pueden crear imágenes sexualizadas de menores ni de personajes en un contexto escolar.');
  }
}
