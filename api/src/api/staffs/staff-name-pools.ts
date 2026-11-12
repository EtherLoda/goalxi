import { StaffRole } from '@goalxi/database';

type Gender = 'male' | 'female';

interface NamePool {
  male: string[];
  female: string[];
  last: string[];
}

/**
 * Name pools are keyed by the portrait's nationality. Keep them broad enough
 * that the same face does not always come with the same name; the portrait
 * catalog supplies gender + nationality, and this module supplies the name.
 */
export const STAFF_NAME_POOLS: Record<string, NamePool> = {
  GB: {
    male: ['James', 'Oliver', 'Harry', 'George', 'Callum', 'Ryan'],
    female: ['Emily', 'Sophie', 'Olivia', 'Amelia', 'Chloe', 'Freya'],
    last: ['Smith', 'Taylor', 'Brown', 'Wilson', 'Walker', 'Reid', 'Hughes'],
  },
  US: {
    male: ['Michael', 'Darius', 'Ethan', 'Marcus', 'Tyler', 'Jordan'],
    female: ['Ashley', 'Madison', 'Taylor', 'Jordan', 'Avery', 'Morgan'],
    last: ['Johnson', 'Reed', 'Brooks', 'Carter', 'Mitchell', 'Hayes'],
  },
  NG: {
    male: ['Emeka', 'Chinedu', 'Tunde', 'Ikenna', 'Segun', 'Kelechi'],
    female: ['Adaeze', 'Ngozi', 'Amara', 'Ifeoma', 'Zainab', 'Folake'],
    last: ['Obi', 'Okafor', 'Adeyemi', 'Eze', 'Balogun', 'Nwosu'],
  },
  BR: {
    male: ['Mateo', 'Lucas', 'Rafael', 'Gabriel', 'Thiago', 'Bruno'],
    female: ['Camila', 'Renata', 'Beatriz', 'Larissa', 'Mariana', 'Juliana'],
    last: ['Silva', 'Rocha', 'Alves', 'Costa', 'Santos', 'Pereira'],
  },
  JP: {
    male: ['Haruto', 'Ren', 'Sota', 'Yuki', 'Kaito', 'Daiki'],
    female: ['Yui', 'Aoi', 'Mei', 'Hana', 'Rin', 'Sakura'],
    last: ['Nakamura', 'Kobayashi', 'Sato', 'Tanaka', 'Watanabe', 'Ito'],
  },
  CN: {
    male: ['Wei', 'Jun', 'Hao', 'Ming', 'Tao', 'Feng'],
    female: ['Mei', 'Lin', 'Xin', 'Yan', 'Jing', 'Lan'],
    last: ['Chen', 'Wang', 'Li', 'Zhang', 'Liu', 'Zhao'],
  },
  IN: {
    male: ['Arjun', 'Rohan', 'Vikram', 'Aditya', 'Karan', 'Rahul'],
    female: ['Priya', 'Ananya', 'Neha', 'Isha', 'Kavya', 'Meera'],
    last: ['Sharma', 'Patel', 'Singh', 'Rao', 'Mehta', 'Kapoor'],
  },
  FR: {
    male: ['Louis', 'Hugo', 'Antoine', 'Julien', 'Mathieu', 'Nicolas'],
    female: ['Camille', 'Lea', 'Manon', 'Chloe', 'Elodie', 'Sophie'],
    last: ['Martin', 'Bernard', 'Dubois', 'Moreau', 'Laurent', 'Lefevre'],
  },
  IT: {
    male: ['Marco', 'Luca', 'Matteo', 'Alessandro', 'Davide', 'Simone'],
    female: ['Elena', 'Giulia', 'Sofia', 'Chiara', 'Francesca', 'Alice'],
    last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano'],
  },
  DE: {
    male: ['Lukas', 'Jonas', 'Felix', 'Maximilian', 'Klaus', 'Tomas'],
    female: ['Anna', 'Lea', 'Clara', 'Lena', 'Sophie', 'Mia'],
    last: ['Mueller', 'Schmidt', 'Berger', 'Wagner', 'Becker', 'Hoffmann'],
  },
  ES: {
    male: ['Alejandro', 'Pablo', 'Sergio', 'Diego', 'Javier', 'Carlos'],
    female: ['Sofia', 'Lucia', 'Marta', 'Elena', 'Paula', 'Carmen'],
    last: ['Garcia', 'Marin', 'Lopez', 'Martinez', 'Sanchez', 'Romero'],
  },
  PT: {
    male: ['Joao', 'Tiago', 'Rui', 'Pedro', 'Andre', 'Miguel'],
    female: ['Ines', 'Beatriz', 'Catarina', 'Sofia', 'Ana', 'Marta'],
    last: ['Silva', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Costa'],
  },
};

const FALLBACK: NamePool = STAFF_NAME_POOLS.GB;

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Honorifics are deliberately sparse: only the medical/psychology roles and
 * the finance director get one. Coaches are shown by name, not "Coach X".
 */
function honorificFor(role: StaffRole): string | null {
  switch (role) {
    case StaffRole.TEAM_DOCTOR:
    case StaffRole.PSYCHOLOGY_COACH:
    case StaffRole.PSYCHOLOGY_EXPERT:
      return 'Dr.';
    case StaffRole.FINANCE_DIRECTOR:
      return 'Director';
    default:
      return null;
  }
}

export function generateStaffName(
  role: StaffRole,
  gender: Gender,
  nationality: string,
): string {
  const pool = STAFF_NAME_POOLS[nationality] ?? FALLBACK;
  const first = pick(gender === 'female' ? pool.female : pool.male);
  const last = pick(pool.last);
  const honorific = honorificFor(role);
  return honorific ? `${honorific} ${first} ${last}` : `${first} ${last}`;
}
