import { say } from '../settings';
import type { DeedId } from '../state/progress';

/** What each deed is called, and what it takes. */
export const deedText = (id: DeedId): { name: string; text: string } =>
  ({
    first: { name: say('First Victory', 'İlk Zafer'), text: say('Win a match', 'Bir maç kazan') },
    captor: { name: say('Conqueror', 'Fatih'), text: say('Capture 100 squads', '100 birlik ele geçir') },
    walls: { name: say('Breaker of Walls', 'Sur Yıkan'), text: say('Bring down 10 castles', '10 kale düşür') },
    charge: { name: say('Unstoppable', 'Durdurulamaz'), text: say('Win 5 attacks in one turn', 'Bir turda 5 saldırı kazan') },
    eyes: { name: say('Sharp Eyes', 'Keskin Göz'), text: say('Strike down 25 squads from afar', 'Okçuyla uzaktan 25 birlik düşür') },
    stones: { name: say('Rain of Stones', 'Taş Yağmuru'), text: say('Bring down 3 castles with an engine', 'Mancınıkla 3 kale düşür') },
    warden: { name: say('Warden of the March', 'Sınır Bekçisi'), text: say('Beat 30 barbarian squads', '30 barbar birliği yen') },
    crowns: { name: say('Four Crowns', 'Dört Taç'), text: say('Win with every kingdom', 'Dört krallıkla da kazan') },
    lands: { name: say('Far and Wide', 'Dört Diyar'), text: say('Win in every land', 'Dört haritada da kazan') },
    lightning: { name: say('Lightning', 'Yıldırım'), text: say('Win within 12 turns', '12 turda kazan') },
    untouched: { name: say('Untouched', 'Dokunulmaz'), text: say('Win with your castle unhurt', 'Kalen hiç vurulmadan kazan') },
    master: { name: say('Master of War', 'Savaş Ustası'), text: say('Win against hard rivals', 'Zor rakiplere karşı kazan') },
    streak: { name: say('Seven Days', 'Yedi Gün'), text: say('Win the battle of the day 7 days in a row', 'Günün savaşını 7 gün üst üste kazan') },
    stars: { name: say('Every Star', 'Bütün Yıldızlar'), text: say('Collect all 36 stars', '36 yıldızın hepsini topla') },
  })[id];
