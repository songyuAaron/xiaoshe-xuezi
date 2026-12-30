import { createSeed } from '../../server/seed.mjs';

// Purely synthetic fixture. No runtime exports or personal activity logs.
export function legacyFixture() {
  const at = Date.parse('2026-12-22T08:00:00Z');
  const db = createSeed(at);
  delete db.dueDayRevision;
  const studentId = 's_synthetic';
  const ids = ['h11', 'h12', 'e04', 'e05', 'e06', 'h13', 'h14', 'h15'];
  const levels = [1, 1, 1, 1, 1, 4, 5, 6];
  db.students = [{
    id: studentId, name: '测试样本', avatar: '🐍', avatarImage: null,
    settings: { dailyNew: 8, reviewLimit: 4 },
    rewards: { stars: 44, totalStarsEarned: 44, stickers: ids.slice() },
  }];
  db.progress = ids.map((knowledgeId, i) => ({
    studentId, knowledgeId, level: levels[i], correctCount: levels[i], wrongCount: 0, streak: levels[i],
    learnedAt: new Date(at - 3600000).toISOString(),
    lastSeenAt: new Date(at).toISOString(),
    dueAt: new Date(at + db.settings.intervalsDays[levels[i] - 1] * 86400000).toISOString(),
  }));
  db.records = db.progress.flatMap(({ knowledgeId, level }) => {
    const { word, type } = db.knowledge.find(k => k.id === knowledgeId);
    return Array.from({ length: level }, (_, i) => ({
      id: 'sample_' + knowledgeId + '_' + i, studentId, knowledgeId, word, type,
      answeredAt: new Date(at - (level - 1 - i) * 60000).toISOString(),
      mode: i ? 'review' : 'new', correct: true, questionType: 'listen',
    }));
  });
  return db;
}
