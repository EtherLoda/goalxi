/**
 * Player Name Database
 * Organized by nationality for realistic name generation.
 *
 * China (`CN`) uses a dedicated structured Chinese + Pinyin generator
 * (`cn-name-database.ts`) producing authentic Han names (`fullName`, e.g.
 * "张伟豪", "武磊", "欧阳致远") paired with exact Pinyin (`latinName`, e.g.
 * "Zhang Weihao", "Wu Lei", "Ouyang Zhiyuan").
 *
 * Other nationalities use expanded Latin-script pools (50-65+ given names x
 * 60-80+ family names per country) with `latinName: null` because `fullName`
 * is already in Latin script.
 */

import {
  CN_SINGLE_GIVEN_NAMES,
  CN_SURNAME_TIERS,
  generateChinesePlayerName,
} from './cn-name-database';

export * from './cn-name-database';

export interface NameDatabase {
  firstNames: string[];
  lastNames: string[];
  /** When true, format `fullName` as `${lastName} ${firstName}` (e.g. KR "Kim Min-jun"). */
  familyFirst?: boolean;
}

export interface GeneratedPlayerName {
  /** Primary display name (Han script for CN, Latin script for other pools). */
  fullName: string;
  /** Romanized Latin name for avatars & EN locale (`null` when `fullName` is already Latin). */
  latinName: string | null;
  /** Given name in primary script. */
  firstName: string;
  /** Family name in primary script. */
  lastName: string;
}

export interface GenerateNameOptions {
  /** Optional RNG in `[0, 1)` for deterministic tests. */
  random?: () => number;
}

export const NAME_DATABASE: Record<string, NameDatabase> = {
  // England / Great Britain
  GB: {
    firstNames: [
      'James', 'Harry', 'Jack', 'Oliver', 'Charlie', 'George', 'Thomas', 'William',
      'Joshua', 'Daniel', 'Matthew', 'Ryan', 'Luke', 'Jake', 'Connor', 'Lewis',
      'Sam', 'Ben', 'Alex', 'Tom', 'Joe', 'Adam', 'Chris', 'Callum',
      'Liam', 'Nathan', 'Owen', 'Mason', 'Ethan', 'Noah', 'Alfie', 'Archie',
      'Theo', 'Henry', 'Oscar', 'Leo', 'Max', 'Dylan', 'Cameron', 'Aidan',
      'Kieran', 'Jordan', 'Declan', 'Harvey', 'Reece', 'Jude', 'Cole', 'Marcus',
      'Kyle', 'Bradley', 'Aaron', 'Scott', 'Jamie', 'Toby', 'Finley', 'Elliot',
      'Morgan', 'Ross', 'Fraser', 'Rory',
    ],
    lastNames: [
      'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Miller', 'Davis', 'Wilson',
      'Anderson', 'Taylor', 'Thomas', 'Moore', 'Jackson', 'White', 'Harris', 'Martin',
      'Thompson', 'Walker', 'Young', 'Allen', 'King', 'Wright', 'Scott', 'Green',
      'Baker', 'Adams', 'Nelson', 'Hill', 'Carter', 'Mitchell', 'Roberts', 'Turner',
      'Phillips', 'Campbell', 'Parker', 'Evans', 'Edwards', 'Collins', 'Stewart', 'Morris',
      'Rogers', 'Reed', 'Cook', 'Bell', 'Murphy', 'Bailey', 'Cooper', 'Richardson',
      'Cox', 'Howard', 'Ward', 'Brooks', 'Watson', 'Kelly', 'Sanders', 'Price',
      'Bennett', 'Wood', 'Barnes', 'Ross', 'Henderson', 'Coleman', 'Jenkins', 'Perry',
      'Powell', 'Long', 'Hughes', 'Butler', 'Simmons', 'Foster', 'Bryant', 'Russell',
      'Griffin', 'Hayes', 'Chapman', 'Shaw', 'Fletcher', 'Barker', 'Walsh', 'Knight',
    ],
  },

  // Spain
  ES: {
    firstNames: [
      'Marcos', 'Diego', 'Carlos', 'Luis', 'Miguel', 'Rafael', 'Gabriel', 'Juan',
      'Pedro', 'Antonio', 'Manuel', 'Jose', 'David', 'Alejandro', 'Sergio', 'Fernando',
      'Eduardo', 'Ricardo', 'Pablo', 'Javier', 'Francisco', 'Raul', 'Alvaro', 'Adrian',
      'Daniel', 'Hugo', 'Lucas', 'Mateo', 'Martin', 'Leo', 'Iker', 'Mario',
      'Jorge', 'Ruben', 'Victor', 'Ivan', 'Oscar', 'Hector', 'Marc', 'Pau',
      'Ferran', 'Unai', 'Mikel', 'Gorka', 'Aitor', 'Inaki', 'Ander', 'Dani',
      'Nico', 'Yeray', 'Borja', 'Rodrigo', 'Cesar', 'Alberto', 'Gonzalo', 'Guillermo',
      'Enrique', 'Jaime', 'Tomas', 'Saul',
    ],
    lastNames: [
      'Garcia', 'Rodriguez', 'Martinez', 'Lopez', 'Gonzalez', 'Perez', 'Sanchez', 'Ramirez',
      'Torres', 'Flores', 'Rivera', 'Gomez', 'Diaz', 'Cruz', 'Morales', 'Reyes',
      'Ortiz', 'Gutierrez', 'Jimenez', 'Ruiz', 'Hernandez', 'Mendoza', 'Vargas', 'Castro',
      'Ramos', 'Alvarez', 'Fernandez', 'Romero', 'Castillo', 'Moreno', 'Munoz', 'Alonso',
      'Navarro', 'Dominguez', 'Vazquez', 'Gil', 'Serrano', 'Blanco', 'Molina', 'Suarez',
      'Ortega', 'Delgado', 'Rubio', 'Marin', 'Sanz', 'Iglesias', 'Medina', 'Cortes',
      'Garrido', 'Santos', 'Lozano', 'Guerrero', 'Cano', 'Prieto', 'Mendez', 'Calvo',
      'Gallego', 'Vidal', 'Leon', 'Herrera', 'Marquez', 'Pena', 'Cabrera', 'Campos',
      'Vega', 'Fuentes', 'Carrasco', 'Diez', 'Caballero', 'Nieto', 'Aguilar', 'Pascual',
      'Santana', 'Herrero', 'Montero', 'Hidalgo', 'Lorenzo', 'Gimenez', 'Ibanez', 'Ferrer',
    ],
  },

  // Brazil
  BR: {
    firstNames: [
      'Paulo', 'Roberto', 'Andre', 'Bruno', 'Thiago', 'Lucas', 'Matheus', 'Felipe',
      'Vinicius', 'Gustavo', 'Leonardo', 'Rodrigo', 'Marcelo', 'Davi', 'Bernardo', 'Gabriel',
      'Rafael', 'Pedro', 'Igor', 'Joao', 'Diego', 'Fabio', 'Julio', 'Caio',
      'Henrique', 'Eduardo', 'Murilo', 'Guilherme', 'Arthur', 'Heitor', 'Enzo', 'Lorenzo',
      'Samuel', 'Daniel', 'Vitor', 'Danilo', 'Renan', 'Douglas', 'Leandro', 'Luan',
      'Breno', 'Kauã', 'Yuri', 'Wesley', 'Ramon', 'Otavio', 'Augusto', 'Cesar',
      'Fernando', 'Flavio', 'Marcos', 'Tiago', 'Alex', 'Alan', 'Allan', 'Everton',
      'Rayan', 'Endrick', 'Savio', 'Estêvão',
    ],
    lastNames: [
      'Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira',
      'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Rocha', 'Almeida',
      'Nascimento', 'Araujo', 'Melo', 'Barbosa', 'Cardoso', 'Teixeira', 'Correia', 'Dias',
      'Mendes', 'Moreira', 'Nunes', 'Vieira', 'Monteiro', 'Cavalcante', 'Freitas', 'Moura',
      'Machado', 'Borges', 'Pinto', 'Azevedo', 'Campos', 'Lopes', 'Fernandes', 'Ramos',
      'Andrade', 'Batista', 'Duarte', 'Farias', 'Nogueira', 'Reis', 'Soares', 'Tavares',
      'Miranda', 'Cunha', 'Siqueira', 'Bezerra', 'Guimaraes', 'Pacheco', 'Santana', 'Coelho',
      'Braga', 'Queiroz', 'Lacerda', 'Brito', 'Medeiros', 'Magalhaes', 'Figueiredo', 'Aguiar',
      'Fonseca', 'Rezende', 'Vasconcelos', 'Barros', 'Xavier', 'Peixoto',
    ],
  },

  // Italy
  IT: {
    firstNames: [
      'Marco', 'Alessandro', 'Lorenzo', 'Matteo', 'Andrea', 'Francesco', 'Luca', 'Giovanni',
      'Simone', 'Federico', 'Davide', 'Stefano', 'Antonio', 'Giuseppe', 'Riccardo', 'Nicola',
      'Tommaso', 'Filippo', 'Leonardo', 'Pietro', 'Gabriele', 'Edoardo', 'Mattia', 'Nicolo',
      'Samuele', 'Christian', 'Giacomo', 'Emanuele', 'Michele', 'Daniele', 'Alberto', 'Roberto',
      'Fabio', 'Claudio', 'Giorgio', 'Paolo', 'Vincenzo', 'Salvatore', 'Domenico', 'Ciro',
      'Gianluca', 'Alessio', 'Jacopo', 'Mirko', 'Dario', 'Enrico', 'Diego', 'Manuel',
      'Raffaele', 'Angelo', 'Pasquale', 'Flavio', 'Valerio', 'Cesare', 'Fabrizio', 'Massimo',
    ],
    lastNames: [
      'Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Colombo', 'Ricci',
      'Marino', 'Greco', 'Bruno', 'Gallo', 'Conti', 'De Luca', 'Mancini', 'Costa',
      'Giordano', 'Rizzo', 'Lombardi', 'Moretti', 'Barbieri', 'Fontana', 'Santoro', 'Mariani',
      'Rinaldi', 'Caruso', 'Ferrara', 'Galli', 'Martini', 'Leone', 'Longo', 'Gentile',
      'Martinelli', 'Vitale', 'Lombardo', 'Serra', 'Coppola', 'De Santis', 'D\'Angelo', 'Marchetti',
      'Parisi', 'Villa', 'Conte', 'Ferraro', 'Ferri', 'Fabbri', 'Bianco', 'Marini',
      'Grasso', 'Valentini', 'Messina', 'Sala', 'De Angelis', 'Gatti', 'Pellegrini', 'Palumbo',
      'Sanna', 'Farina', 'Rizzi', 'Monti', 'Cattaneo', 'Morelli', 'Amato', 'Silvestri',
      'Mazza', 'Testa', 'Grassi', 'Pellegrino', 'Carbone', 'Giuliani', 'Benedetti', 'Barone',
    ],
  },

  // France
  FR: {
    firstNames: [
      'Antoine', 'Alexandre', 'Maxime', 'Nicolas', 'Pierre', 'Louis', 'Hugo', 'Theo',
      'Jules', 'Clement', 'Raphael', 'Arthur', 'Mathis', 'Romain', 'Lucas', 'Thomas',
      'Nathan', 'Leo', 'Gabriel', 'Enzo', 'Paul', 'Baptiste', 'Valentin', 'Julien',
      'Quentin', 'Adrien', 'Florian', 'Damien', 'Sebastien', 'Benjamin', 'Mathieu', 'Guillaume',
      'Alexis', 'Axel', 'Sacha', 'Noah', 'Ethan', 'Mael', 'Nolan', 'Yanis',
      'Ibrahim', 'Moussa', 'Kylian', 'Ousmane', 'Aurelien', 'Eduardo', 'Matteo', 'Loic',
      'Corentin', 'Benoit', 'Vincent', 'Olivier', 'Cedric', 'Fabien', 'Sylvain', 'Remi',
    ],
    lastNames: [
      'Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand',
      'Leroy', 'Moreau', 'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'Roux',
      'Vincent', 'Fournier', 'Morel', 'Girard', 'Andre', 'Lefevre', 'Mercier', 'Dupont',
      'Lambert', 'Bonnet', 'Francois', 'Martinez', 'Legrand', 'Garnier', 'Faure', 'Rousseau',
      'Blanc', 'Guerin', 'Muller', 'Henry', 'Roussel', 'Nicolas', 'Perrin', 'Morin',
      'Mathieu', 'Clement', 'Gauthier', 'Dumont', 'Lopez', 'Fontaine', 'Chevalier', 'Robin',
      'Masson', 'Sanchez', 'Gerard', 'Nguyen', 'Boyer', 'Denis', 'Lemaire', 'Duval',
      'Joly', 'Gautier', 'Roger', 'Roche', 'Roy', 'Noel', 'Meyer', 'Lucas',
      'Meunier', 'Jean', 'Perez', 'Marchand', 'Dufour', 'Blanchard', 'Barbier', 'Brun',
    ],
  },

  // Germany
  DE: {
    firstNames: [
      'Lukas', 'Leon', 'Maximilian', 'Felix', 'Jonas', 'Elias', 'Noah', 'Paul',
      'Finn', 'Julian', 'Ben', 'Tim', 'Moritz', 'Nico', 'Erik', 'David',
      'Jan', 'Luca', 'Simon', 'Marcel', 'Tobias', 'Philipp', 'Sebastian', 'Niklas',
      'Florian', 'Fabian', 'Johannes', 'Daniel', 'Kevin', 'Dennis', 'Patrick', 'Dominik',
      'Robin', 'Max', 'Tom', 'Emil', 'Anton', 'Jakob', 'Oskar', 'Henry',
      'Matteo', 'Liam', 'Hannes', 'Lennart', 'Bastian', 'Stefan', 'Christian', 'Matthias',
      'Marco', 'Timo', 'Kai', 'Joshua', 'Jamal', 'Leroy', 'Serge', 'Marc',
    ],
    lastNames: [
      'Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker',
      'Schulz', 'Hoffmann', 'Koch', 'Bauer', 'Richter', 'Klein', 'Wolf', 'Schröder',
      'Neumann', 'Schwarz', 'Zimmermann', 'Braun', 'Krüger', 'Hofmann', 'Hartmann', 'Lange',
      'Schmitt', 'Werner', 'Schmitz', 'Krause', 'Meier', 'Lehmann', 'Schmid', 'Schulze',
      'Maier', 'Köhler', 'Herrmann', 'König', 'Walter', 'Mayer', 'Huber', 'Kaiser',
      'Fuchs', 'Peters', 'Lang', 'Scholz', 'Möller', 'Weiß', 'Jung', 'Hahn',
      'Schubert', 'Vogel', 'Friedrich', 'Keller', 'Günther', 'Frank', 'Berger', 'Winkler',
      'Roth', 'Beck', 'Lorenz', 'Baumann', 'Franke', 'Albrecht', 'Schuster', 'Simon',
      'Ludwig', 'Böhm', 'Winter', 'Kraus', 'Martin', 'Schumacher', 'Krämer', 'Vogt',
    ],
  },

  // Netherlands
  NL: {
    firstNames: [
      'Lars', 'Daan', 'Siem', 'Bram', 'Thijs', 'Ruben', 'Sem', 'Milan',
      'Stijn', 'Luuk', 'Jesse', 'Jasper', 'Niels', 'Robin', 'Kevin', 'Dennis',
      'Tom', 'Tim', 'Max', 'Finn', 'Noah', 'Lucas', 'Sander', 'Jeroen',
      'Bas', 'Joost', 'Wouter', 'Pieter', 'Martijn', 'Rick', 'Nick', 'Sven',
      'Koen', 'Timo', 'Mees', 'Gijs', 'Floris', 'Hugo', 'Cas', 'Teun',
      'Matthijs', 'Frenkie', 'Cody', 'Denzel', 'Jurrien', 'Xavi', 'Tijjani', 'Stefan',
      'Virgil', 'Memphis', 'Daley', 'Nathan', 'Quinten', 'Joey', 'Bart', 'Mark',
    ],
    lastNames: [
      'De Jong', 'Jansen', 'De Vries', 'Van den Berg', 'Van Dijk', 'Bakker', 'Janssen', 'Visser',
      'Smit', 'Meijer', 'De Boer', 'Mulder', 'De Groot', 'Bos', 'Vos', 'Peters',
      'Hendriks', 'Van Leeuwen', 'Dekker', 'Brouwer', 'De Wit', 'Dijkstra', 'Smits', 'De Graaf',
      'Van der Meer', 'Van der Linden', 'Kok', 'Jacobs', 'De Haan', 'Vermeer', 'Van den Heuvel', 'Van der Veen',
      'Van den Broek', 'De Bruijn', 'De Bruin', 'Van der Heijden', 'Schouten', 'Van Beek', 'Willems', 'Van Vliet',
      'Van de Ven', 'Hoekstra', 'Maas', 'Verhoeven', 'Koster', 'Van Dam', 'Van der Wal', 'Prins',
      'Blom', 'Huisman', 'Peeters', 'De Jonge', 'Kuipers', 'Van Veen', 'Post', 'Kuiper',
      'Veenstra', 'Kramer', 'Van den Brink', 'Scholten', 'Van Wijk', 'Postma', 'Martens', 'Vink',
    ],
  },

  // Argentina
  AR: {
    firstNames: [
      'Lionel', 'Diego', 'Sergio', 'Angel', 'Gonzalo', 'Javier', 'Pablo', 'Martin',
      'Nicolas', 'Ezequiel', 'Maximiliano', 'Lucas', 'Fernando', 'Rodrigo', 'Facundo', 'Julian',
      'Lautaro', 'Enzo', 'Alexis', 'Cristian', 'Lisandro', 'Nahuel', 'Marcos', 'Leandro',
      'Guido', 'German', 'Juan', 'Emiliano', 'Geronimo', 'Franco', 'Thiago', 'Alejandro',
      'Matias', 'Agustin', 'Tomas', 'Ignacio', 'Federico', 'Santiago', 'Joaquin', 'Bautista',
      'Ramiro', 'Mariano', 'Esteban', 'Hernan', 'Damian', 'Gaston', 'Mauro', 'Luciano',
      'Claudio', 'Valentin', 'Alan', 'Kevin', 'Exequiel', 'Giovani', 'Paulo', 'Emilio',
    ],
    lastNames: [
      'Fernandez', 'Rodriguez', 'Gonzalez', 'Garcia', 'Martinez', 'Lopez', 'Diaz', 'Perez',
      'Alvarez', 'Torres', 'Ramirez', 'Flores', 'Silva', 'Romero', 'Sosa', 'Ruiz',
      'Gomez', 'Benitez', 'Acosta', 'Medina', 'Herrera', 'Suarez', 'Aguirre', 'Gimenez',
      'Gutierrez', 'Pereyra', 'Rojas', 'Molina', 'Castro', 'Ortiz', 'Nunez', 'Luna',
      'Juarez', 'Cabrera', 'Rios', 'Ferreyra', 'Godoy', 'Morales', 'Dominguez', 'Moreno',
      'Peralta', 'Vega', 'Carrizo', 'Quiroga', 'Castillo', 'Ledesma', 'Ojeda', 'Ponce',
      'Vera', 'Vazquez', 'Villalba', 'Cardozo', 'Navarro', 'Coronel', 'Ramos', 'Vargas',
      'Caceres', 'Arias', 'Figueroa', 'Correa', 'Maldonado', 'Paz', 'Rivero', 'Miranda',
      'Mansilla', 'Farias', 'Roldan', 'Mendez', 'Guzman', 'Aguero', 'Paredes', 'Tagliafico',
    ],
  },

  // Portugal
  PT: {
    firstNames: [
      'Cristiano', 'Bruno', 'Joao', 'Diogo', 'Bernardo', 'Ruben', 'Andre', 'Pedro',
      'Goncalo', 'Ricardo', 'Tiago', 'Nuno', 'Rui', 'Miguel', 'Rafael', 'Francisco',
      'Tomas', 'Martim', 'Rodrigo', 'Afonso', 'Duarte', 'Guilherme', 'Gabriel', 'Lourenco',
      'Lucas', 'Mateus', 'Vicente', 'Salvador', 'Henrique', 'Vasco', 'Filipe', 'Hugo',
      'Luis', 'Jose', 'Carlos', 'Antonio', 'Manuel', 'Paulo', 'Sergio', 'Marco',
      'Fabio', 'Nelson', 'Renato', 'Danilo', 'William', 'Vitor', 'Matheus', 'Samuel',
      'Daniel', 'David', 'Eduardo', 'Jorge', 'Alexandre', 'Leonardo', 'Simao', 'Gustavo',
    ],
    lastNames: [
      'Silva', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Costa', 'Rodrigues', 'Martins',
      'Jesus', 'Sousa', 'Fernandes', 'Goncalves', 'Gomes', 'Lopes', 'Marques', 'Alves',
      'Almeida', 'Ribeiro', 'Pinto', 'Carvalho', 'Teixeira', 'Moreira', 'Correia', 'Mendes',
      'Nunes', 'Soares', 'Vieira', 'Monteiro', 'Cardoso', 'Rocha', 'Raposo', 'Neves',
      'Coelho', 'Cruz', 'Cunha', 'Pires', 'Ramos', 'Reis', 'Simoes', 'Antunes',
      'Matos', 'Fonseca', 'Machado', 'Araujo', 'Barbosa', 'Tavares', 'Lourenco', 'Castro',
      'Figueiredo', 'Azevedo', 'Freitas', 'Magalhaes', 'Henriques', 'Lima', 'Guerreiro', 'Baptista',
      'Pinheiro', 'Faria', 'Borges', 'Campos', 'Nogueira', 'Mota', 'Andrade', 'Duarte',
    ],
  },

  // United States
  US: {
    firstNames: [
      'Christian', 'Tyler', 'Weston', 'Tim', 'Giovanni', 'Josh', 'Walker', 'Brenden',
      'Matt', 'Michael', 'Ethan', 'Liam', 'Noah', 'Mason', 'Logan', 'Lucas',
      'Jacob', 'Jackson', 'Aiden', 'Caleb', 'Ryan', 'Nathan', 'Dylan', 'Luke',
      'Andrew', 'Jack', 'Owen', 'Gabriel', 'Carter', 'Jayden', 'Connor', 'Isaac',
      'Landon', 'Hunter', 'Wyatt', 'Julian', 'Aaron', 'Evan', 'Jordan', 'Brandon',
      'Austin', 'Cameron', 'Cole', 'chase', 'Tanner', 'Gavin', 'Zachary', 'Kevin',
      'Kyle', 'Trevor', 'Miles', 'Malik', 'Darius', 'Isaiah', 'Xavier', 'Devin',
    ].map((n) => n[0].toUpperCase() + n.slice(1)),
    lastNames: [
      'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Miller', 'Davis', 'Wilson',
      'Anderson', 'Taylor', 'Thomas', 'Moore', 'Jackson', 'Martin', 'Lee', 'Thompson',
      'White', 'Harris', 'Clark', 'Lewis', 'Robinson', 'Walker', 'Young', 'Allen',
      'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Nelson', 'Hill',
      'Campbell', 'Mitchell', 'Roberts', 'Carter', 'Phillips', 'Evans', 'Turner', 'Parker',
      'Collins', 'Edwards', 'Stewart', 'Morris', 'Murphy', 'Cook', 'Rogers', 'Morgan',
      'Peterson', 'Cooper', 'Reed', 'Bailey', 'Bell', 'Howard', 'Ward', 'Brooks',
      'Sanders', 'Price', 'Bennett', 'Wood', 'Barnes', 'Ross', 'Henderson', 'Coleman',
      'Jenkins', 'Perry', 'Powell', 'Long', 'Patterson', 'Hughes', 'Washington', 'Butler',
    ],
  },

  // China (canonical structured data lives in cn-name-database.ts; these arrays
  // mirror the Han pools so any code inspecting NAME_DATABASE.CN sees real Han entries)
  CN: {
    firstNames: CN_SINGLE_GIVEN_NAMES.map((e) => e.zh),
    lastNames: CN_SURNAME_TIERS.flatMap((tier) => tier.entries.map((e) => e.zh)),
    familyFirst: true,
  },

  // Japan
  JP: {
    firstNames: [
      'Takumi', 'Takefusa', 'Yuya', 'Shinji', 'Keisuke', 'Takashi', 'Yuto', 'Hiroki',
      'Daichi', 'Shoya', 'Ritsu', 'Kaoru', 'Junya', 'Haruto', 'Ren', 'Sota',
      'Yuki', 'Kaito', 'Daiki', 'Riku', 'Sora', 'Yuma', 'Asahi', 'Minato',
      'Aoi', 'Hinata', 'Itsuki', 'Yamato', 'Kenta', 'Shota', 'Ryota', 'Koki',
      'Kazuki', 'Naoki', 'Tatsuya', 'Kenji', 'Koji', 'Masato', 'Tomoya', 'Shohei',
      'Yosuke', 'Kosuke', 'Daisuke', 'Ryosuke', 'Keita', 'Yuta', 'Shun', 'Hayato',
      'Takeru', 'Takuma', 'Ayase', 'Ao', 'Wataru', 'Hidemasa', 'Ko', 'Yukinari',
    ],
    lastNames: [
      'Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura',
      'Kobayashi', 'Kato', 'Yoshida', 'Yamada', 'Sasaki', 'Yamaguchi', 'Matsumoto', 'Inoue',
      'Kimura', 'Hayashi', 'Shimizu', 'Yamazaki', 'Mori', 'Abe', 'Ikeda', 'Hashimoto',
      'Yamashita', 'Ishikawa', 'Nakajima', 'Maeda', 'Fujita', 'Ogawa', 'Goto', 'Okada',
      'Hasegawa', 'Murakami', 'Kondo', 'Ishii', 'Saito', 'Sakamoto', 'Endo', 'Aoki',
      'Fujii', 'Nishimura', 'Fukuda', 'Ota', 'Miura', 'Fujiwara', 'Okamoto', 'Matsuda',
      'Nakagawa', 'Nakano', 'Harada', 'Ono', 'Tamura', 'Takeuchi', 'Kaneko', 'Wada',
      'Nakayama', 'Ishida', 'Ueda', 'Morita', 'Hara', 'Shibata', 'Sakai', 'Kudo',
      'Yokoyama', 'Miyazaki', 'Miyamoto', 'Uchida', 'Takagi', 'Ando', 'Taniguchi', 'Ohno',
    ],
  },

  // South Korea (familyFirst: true -> "Kim Min-jun")
  KR: {
    firstNames: [
      'Min-jun', 'Seo-jun', 'Do-yun', 'Ji-hoon', 'Hyun-woo', 'Seung-ho', 'Joon-hyuk', 'Tae-yang',
      'Woo-jin', 'Gun-woo', 'Ye-jun', 'Si-woo', 'Ju-won', 'Ji-ho', 'Ha-jun', 'Yu-jun',
      'Eun-woo', 'Sun-woo', 'Jin-woo', 'Dong-hyun', 'Jae-sung', 'Kang-in', 'Min-jae', 'Hee-chan',
      'In-beom', 'Young-gwon', 'Hyun-jun', 'Seung-won', 'Sang-ho', 'Tae-hwan', 'Jin-su', 'Chang-hoon',
      'Gue-sung', 'Woo-young', 'Seon-min', 'Dong-jun', 'Jun-ho', 'Yong-woo', 'Hyun-seok', 'Min-kyu',
      'Ji-sung', 'Sung-yueng', 'Chung-yong', 'Bo-kyung', 'Jae-hyuk', 'Ho-jun', 'Ki-sung', 'Byeong-jun',
      'Seok-hyun', 'Yeong-jae', 'Dae-won', 'Jeong-ho', 'Won-sang', 'Se-hun', 'Hyeon-gyu', 'Min-hyeok',
    ],
    lastNames: [
      'Kim', 'Lee', 'Park', 'Choi', 'Jung', 'Kang', 'Cho', 'Yoon',
      'Jang', 'Lim', 'Han', 'Oh', 'Seo', 'Shin', 'Kwon', 'Hwang',
      'Ahn', 'Song', 'Jeon', 'Hong', 'Yoo', 'Ko', 'Moon', 'Yang',
      'Son', 'Bae', 'Baek', 'Heo', 'Nam', 'Sim', 'Roh', 'Ha',
      'Kwak', 'Sung', 'Cha', 'Joo', 'Woo', 'Koo', 'Min', 'Ryu',
      'Na', 'Jin', 'Ji', 'Eom', 'Chae', 'Won', 'Cheon', 'Bang',
      'Gong', 'Hyun', 'Ham', 'Byun', 'Yeom', 'Yeo', 'Choo', 'Do',
      'So', 'Seok', 'Seon', 'Seol',
    ],
    familyFirst: true,
  },

  // Mexico
  MX: {
    firstNames: [
      'Hirving', 'Raul', 'Javier', 'Andres', 'Hector', 'Jesus', 'Carlos', 'Edson',
      'Cesar', 'Guillermo', 'Santiago', 'Diego', 'Luis', 'Miguel', 'Alejandro', 'Jose',
      'Juan', 'Antonio', 'Francisco', 'Daniel', 'David', 'Jorge', 'Fernando', 'Ricardo',
      'Eduardo', 'Roberto', 'Arturo', 'Gabriel', 'Rafael', 'Oscar', 'Sergio', 'Manuel',
      'Victor', 'Ivan', 'Erick', 'Alexis', 'Orbelin', 'Uriel', 'Johan', 'Gerardo',
      'Israel', 'Julian', 'Mateo', 'Sebastian', 'Emiliano', 'Leonardo', 'Rodrigo', 'Adrian',
      'Alan', 'Kevin', 'angel', 'Omar', 'Marco', 'Braulio', 'Rogelio', 'Nestor',
    ].map((n) => n[0].toUpperCase() + n.slice(1)),
    lastNames: [
      'Hernandez', 'Garcia', 'Martinez', 'Lopez', 'Gonzalez', 'Perez', 'Rodriguez', 'Sanchez',
      'Ramirez', 'Cruz', 'Flores', 'Gomez', 'Morales', 'Vazquez', 'Reyes', 'Jimenez',
      'Torres', 'Diaz', 'Gutierrez', 'Ruiz', 'Mendoza', 'Aguilar', 'Ortiz', 'Moreno',
      'Castillo', 'Romero', 'Alvarez', 'Mendez', 'Chavez', 'Rivera', 'Juarez', 'Ramos',
      'Dominguez', 'Herrera', 'Medina', 'Castro', 'Vargas', 'Guzman', 'Velazquez', 'Munoz',
      'Rojas', 'De la Cruz', 'Contreras', 'Salazar', 'Luna', 'Ortega', 'Santiago', 'Guerrero',
      'Estrada', 'Bautista', 'Cortes', 'Soto', 'Alvarado', 'Espinoza', 'Lara', 'Avila',
      'Rios', 'Cervantes', 'Silva', 'Delgado', 'Vega', 'Marquez', 'Sandoval', 'Carrillo',
      'Leon', 'Mejia', 'Solis', 'Nunez', 'Campos', 'Pena', 'Lozano', 'Guardado',
    ],
  },
};

/**
 * Get all available nationality codes.
 */
export function getNationalityCodes(): string[] {
  return Object.keys(NAME_DATABASE);
}

/**
 * Normalize a name result from either the new `GeneratedPlayerName` shape or
 * a legacy `{ firstName, lastName }` test stub into `{ fullName, latinName }`.
 */
export function resolveGeneratedPlayerName(result: {
  firstName: string;
  lastName: string;
  fullName?: string;
  latinName?: string | null;
}): { name: string; latinName: string | null } {
  return {
    name: result.fullName ?? `${result.firstName} ${result.lastName}`,
    latinName: result.latinName ?? null,
  };
}

/**
 * Get a random name for a specific nationality.
 *
 * - For `'CN'`, returns a weighted Chinese Han name (`fullName`, e.g. "张伟豪")
 *   with exact paired Pinyin (`latinName`, e.g. "Zhang Weihao").
 * - For all other nationalities, returns a Latin-script name (`latinName: null`).
 */
export function getRandomNameByNationality(
  nationality: string,
  options?: GenerateNameOptions,
): GeneratedPlayerName {
  const rand = options?.random ?? Math.random;

  if (nationality === 'CN') {
    const cn = generateChinesePlayerName(options);
    return {
      fullName: cn.fullName,
      latinName: cn.latinName,
      firstName: cn.firstName,
      lastName: cn.lastName,
    };
  }

  const database = NAME_DATABASE[nationality] ?? NAME_DATABASE['GB'];
  const firstName =
    database.firstNames[Math.floor(rand() * database.firstNames.length)];
  const lastName =
    database.lastNames[Math.floor(rand() * database.lastNames.length)];
  const fullName = database.familyFirst
    ? `${lastName} ${firstName}`
    : `${firstName} ${lastName}`;

  return {
    fullName,
    latinName: null,
    firstName,
    lastName,
  };
}

/**
 * Get a random nationality code.
 */
export function getRandomNationality(random: () => number = Math.random): string {
  const nationalities = getNationalityCodes();
  return nationalities[Math.floor(random() * nationalities.length)];
}
