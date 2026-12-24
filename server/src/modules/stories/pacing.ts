/** Directiva de ritmo (control 1-5 del asistente de historias). Se teje en las
 *  reglas narrativas de la historia, así que llega a cada turno de juego.
 *
 *  El ritmo es CADENCIA —cuánto avanza cada respuesta—, no una orden de meter
 *  giros. Las versiones antiguas de 4 y 5 («sorprende a menudo con giros y
 *  complicaciones», «cada escena introduce algo nuevo») chocaban con el prompt
 *  base y los modelos locales obedecían a la historia: cada turno sembraba un
 *  misterio nuevo (desconocidos, papeleo sospechoso, notas anónimas) y la trama
 *  se volvía recargada y confusa. Ver docs/reports/raw-coherencia-qwen-aozaki.md. */
export function pacingDirective(pacing: number): string {
  switch (Math.min(5, Math.max(1, Math.round(pacing)))) {
    case 1:
      return 'Muy pausado y contemplativo. Prioriza la introspección, el detalle sensorial, las conversaciones largas y el desarrollo emocional. Los acontecimientos importantes son escasos y se construyen con lentitud; deja respirar las escenas.';
    case 2:
      return 'Pausado. Da espacio a la atmósfera y a los personajes; los giros importantes llegan poco a poco, sin prisa.';
    case 3:
      return 'Equilibrado. Alterna momentos tranquilos de desarrollo con escenas de acción o tensión.';
    case 4:
      return PACING_4;
    default:
      return PACING_5;
  }
}

const PACING_4 =
  'Ágil. Cada respuesta hace avanzar la situación con hechos concretos —decisiones, encuentros, consecuencias— sin rodeos. ' +
  'Las complicaciones nacen de lo ya establecido (los personajes, lo que quieren y los eventos pendientes), no de misterios nuevos.';

const PACING_5 =
  'Muy rápido. Escenas cortas, consecuencias inmediatas y poca pausa descriptiva. ' +
  'La velocidad sale de empujar lo que ya está en marcha —objetivos, amenazas y eventos pendientes—, no de inventar un misterio o un peligro nuevo en cada escena.';

/** Textos antiguos ya guardados en `stories.narrative_rules` → texto actual.
 *  runMigrations los sustituye en cada arranque (idempotente: el texto viejo
 *  desaparece tras la primera pasada). */
export const LEGACY_PACING_DIRECTIVES: ReadonlyArray<readonly [string, string]> = [
  ['Ágil. Suceden cosas con frecuencia: mantén la tensión alta y sorprende al jugador a menudo con giros y complicaciones.', PACING_4],
  ['Muy rápido y frenético. Constantemente ocurren acontecimientos sorprendentes, giros inesperados y peligros. Cada escena introduce algo nuevo; nunca hay tiempos muertos.', PACING_5],
];
