import { byteEstimate, type Compact, type Line } from './core.js';

// Demo patterns deliberately cover a few explicit commitments and resolutions.
// Only a first-person commitment can resolve to the segment's internal speaker.
const rules = [
  ['DECISION', /on part sur deux lots/i, 'Organiser la mission en deux lots'],
  [
    'ACTION',
    /je prépare la grille d.analyse des coûts de transport/i,
    'Préparer la grille d’analyse des coûts de transport',
  ],
  [
    'ACTION',
    /je regarde les dates de mon côté quand rouen est fixé/i,
    'Vérifier les dates après confirmation de Rouen',
  ],
  ['ACTION', /je vous envoie un planning en un seul lot/i, 'Envoyer le planning en un seul lot'],
  ['DECISION', /tours passe en novembre/i, 'Reporter la visite de Tours à novembre'],
  ['ACTION', /je vous confirme les dates par mail/i, 'Confirmer les dates par courriel'],
  [
    'ACTION',
    /je transmets ta demande et ma proposition/i,
    'Transmettre la demande et la proposition',
  ],
  ['ACTION', /je publie l.annonce/i, 'Publier l’annonce'],
  ['ACTION', /je chiffre le surcoût/i, 'Chiffrer le surcoût'],
  ['ACTION', /on vous recontacte/i, 'Reprendre contact', false],
  ['ACTION', /je rédige un avenant/i, 'Rédiger un avenant au contrat'],
  [
    'ACTION',
    /je bloque deux heures lundi avec deux gestionnaires/i,
    'Réserver deux heures avec les gestionnaires',
  ],
  [
    'DECISION',
    /neuf heures et quart, à partir de lundi/i,
    'Fixer le rendez-vous à 9 h 15 à partir de lundi',
  ],
  ['ACTION', /sortir l.export du formulaire/i, 'Préparer l’export du formulaire', false],
] as const;

export function simulate(lines: Line[]): Compact {
  const result: Compact = { actions: [], decisions: [] };
  for (const [source, speaker, text] of lines) {
    for (const [kind, pattern, title, assign] of rules) {
      if (!pattern.test(text)) continue;
      if (kind === 'ACTION')
        result.actions.push({
          title,
          assignee: assign === false ? null : speaker,
          dueDate: null,
          sources: [source],
        });
      else result.decisions.push({ title, sources: [source] });
    }
  }
  return result;
}

export const simulator = {
  counter: byteEstimate,
  async extract({ lines }: { lines: Line[] }) {
    return { output: simulate(lines), finish: 'stop' as const };
  },
};
