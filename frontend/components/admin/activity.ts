import type { AdminActivity } from "@/src/backend/admin/types";
import type { Indicateur } from "./services";

function indicateur(value: number, previous?: number): Indicateur {
  const valeur = String(value);
  if (!previous || previous < 0) return { valeur };
  const variation = (value - previous) * 100 / previous;
  return {
    valeur,
    tendance: variation.toLocaleString("fr-FR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }) + " %",
    hausse: variation === 0 ? undefined : variation > 0,
  };
}

export function dashboard(activity: AdminActivity, period: 7 | 30, users: number, docs: number) {
  const { days, satisfaction } = activity;
  // Le jour d'installation peut être partiel. Ne jamais le prendre comme référence.
  function questions(length: number) {
    const sum = (points: AdminActivity["days"]) => points.reduce((total, p) => total + p.questions, 0);
    const previous = days.length > length * 2 ? sum(days.slice(-length * 2, -length)) : undefined;
    return indicateur(sum(days.slice(-length)), previous);
  }
  return {
    points: days.slice(-period),
    questions: questions(7),
    periodQuestions: questions(period),
    students: indicateur(activity.active, days.length > 14 ? activity.previousActive : undefined),
    users: indicateur(users, days.length > 7 ? users - activity.usersDelta : undefined),
    documents: indicateur(docs, days.length > 7 ? docs - activity.docsDelta : undefined),
    satisfaction: { valeur: satisfaction === null ? "Aucune évaluation" : satisfaction.toLocaleString("fr-FR") + " %" },
  };
}
