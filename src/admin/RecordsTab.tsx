import { useMemo, useState } from 'react';
import { resetDemo } from '../api';
import type { AdminOverview, AnswerRecord } from '../types';
import { QUESTION_TYPE_LABEL, TYPE_LABEL } from '../types';
import { ConfirmDialog, formatDateTime } from './shared';
import { AvatarFace } from '../components/StudentAvatar';

function ModeLabel({ record }: { record: AnswerRecord }) {
  return (
    <span className={`record-mode record-mode--${record.mode}`}>
      {record.mode === 'new' ? '新学' : '复习'}
    </span>
  );
}

export function RecordsTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [studentFilter, setStudentFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState<'all' | 'correct' | 'wrong'>('all');
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const studentById = new Map(data.students.map((student) => [student.id, student]));
  const totals = useMemo(() => {
    const correct = data.records.filter((record) => record.correct).length;
    const total = data.records.length;
    return {
      total,
      correct,
      wrong: total - correct,
      accuracy: total ? Math.round((correct / total) * 100) : 0,
    };
  }, [data.records]);

  const rows = useMemo(() => {
    return data.records
      .filter((record) => studentFilter === 'all' || record.studentId === studentFilter)
      .filter((record) => {
        if (resultFilter === 'correct') return record.correct;
        if (resultFilter === 'wrong') return !record.correct;
        return true;
      })
      .slice(0, 120);
  }, [data.records, resultFilter, studentFilter]);

  const doReset = async () => {
    if (resetting) return;
    setResetting(true);
    setResetError(null);
    try {
      await resetDemo();
      await onChanged();
      setConfirmReset(false);
      setStudentFilter('all');
      setResultFilter('all');
      notify('演示数据已经回到刚准备好时的样子啦');
    } catch (reason) {
      setResetError(reason instanceof Error ? reason.message : '重置没有成功，请再试一次。');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="admin-tab-panel">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">每一次小小的回答，都值得被温柔地记下</p>
          <h2>学习记录</h2>
          <p className="admin-section-desc">
            最新答题记录都在这里：答对还是答错、什么时候、哪个知识果、什么题型。演示时也可以一键回到初始数据。
          </p>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--danger-soft"
          onClick={() => {
            setResetError(null);
            setConfirmReset(true);
          }}
          data-testid="reset-demo-data"
        >
          <span aria-hidden="true">↺</span> 重置演示数据
        </button>
      </div>

      <div className="records-summary">
        <div className="records-summary__card records-summary__card--mint">
          <span className="records-summary__icon" aria-hidden="true">📝</span>
          <span><small>最近答题</small><b>{totals.total}</b><em>条</em></span>
        </div>
        <div className="records-summary__card records-summary__card--yellow">
          <span className="records-summary__icon" aria-hidden="true">🌞</span>
          <span><small>答对的时刻</small><b>{totals.correct}</b><em>次</em></span>
        </div>
        <div className="records-summary__card records-summary__card--peach">
          <span className="records-summary__icon" aria-hidden="true">🌱</span>
          <span><small>需要再想想</small><b>{totals.wrong}</b><em>次</em></span>
        </div>
        <div className="records-summary__card records-summary__card--blue">
          <span className="records-summary__icon" aria-hidden="true">🍀</span>
          <span><small>答对比例</small><b>{totals.accuracy}</b><em>%</em></span>
        </div>
      </div>

      <div className="records-toolbar">
        <label className="admin-select-field">
          <span className="sr-only">按小朋友筛选答题记录</span>
          <select value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)} aria-label="按小朋友筛选答题记录" data-testid="records-student-filter">
            <option value="all">全部小朋友</option>
            {data.students.map((student) => (
              <option key={student.id} value={student.id}>{student.name}</option>
            ))}
          </select>
        </label>
        <div className="segmented" role="group" aria-label="按答题结果筛选">
          <button type="button" className={resultFilter === 'all' ? 'is-active' : ''} onClick={() => setResultFilter('all')}>全部</button>
          <button type="button" className={resultFilter === 'correct' ? 'is-active' : ''} onClick={() => setResultFilter('correct')}>答对</button>
          <button type="button" className={resultFilter === 'wrong' ? 'is-active' : ''} onClick={() => setResultFilter('wrong')}>答错</button>
        </div>
        <span className="records-toolbar__hint">
          提示：答错不扣星星，答错的知识果会在当次会话后段再回来。
        </span>
      </div>

      <div className="admin-table-card">
        {rows.length > 0 ? (
          <div className="admin-table-scroll">
            <table className="data-table records-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>小朋友</th>
                  <th>知识果</th>
                  <th>类型</th>
                  <th>学习环节</th>
                  <th>题目类型</th>
                  <th>结果</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((record) => {
                  const student = studentById.get(record.studentId);
                  return (
                    <tr key={record.id} className={record.correct ? '' : 'record-row--wrong'}>
                      <td><span className="record-time">{formatDateTime(record.answeredAt, data.settings.timeZone)}</span></td>
                      <td>
                        <span className="memory-student">
                          <span style={{ background: student?.color ?? '#ffe3ae' }} aria-hidden="true">
                            <AvatarFace student={{ avatar: student?.avatar ?? '🙂', avatarImage: student?.avatarImage ?? null, name: student?.name }} />
                          </span>
                          {student?.name ?? '已移除的小朋友'}
                        </span>
                      </td>
                      <td><strong className="record-word">{record.word}</strong></td>
                      <td><span className={`type-tag type-tag--${record.type}`}>{TYPE_LABEL[record.type]}</span></td>
                      <td><ModeLabel record={record} /></td>
                      <td><span className="question-type-tag">{QUESTION_TYPE_LABEL[record.questionType] ?? record.questionType}</span>{record.speechFallback === 'teacher-confirmed' && <span className="question-type-tag" data-testid="record-fallback-tag"> · 老师确认</span>}</td>
                      <td>
                        <span className={`result-pill ${record.correct ? 'result-pill--correct' : 'result-pill--wrong'}`}>
                          <span aria-hidden="true">{record.correct ? '✓' : '·'}</span>
                          {record.correct ? '答对' : '再想想'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty">
            <span aria-hidden="true">🕊️</span>
            <strong>暂时没有符合条件的记录</strong>
            <p>去掉筛选条件，或者去儿童端完成一次学习试试。</p>
            <button type="button" className="admin-btn admin-btn--soft" onClick={() => { setStudentFilter('all'); setResultFilter('all'); }}>
              清空筛选
            </button>
          </div>
        )}
        <footer className="admin-table-foot">
          <span>显示最近 <b>{rows.length}</b> 条{data.records.length > 120 ? '（最多显示 120 条）' : ''}</span>
          <span>按答题时间倒序</span>
        </footer>
      </div>

      <p className="admin-hint-line">
        <span aria-hidden="true">🧹</span>
        “重置演示数据”会恢复 20 个汉字 + 21 个英文词和 3 位演示小朋友，并清掉之后新增、修改与学习记录。
      </p>

      {confirmReset && (
        <ConfirmDialog
          title="要把演示数据恢复成一开始的样子吗？"
          description={
            <>
              <p>这会把词库恢复为 20 个汉字 + 21 个英文词，恢复 豆豆、糖糖、小满 三位小朋友。</p>
              <p>之后新增的词、学生、学习进度和答题记录都会清空，别的页面也会一起更新。</p>
            </>
          }
          confirmLabel="重置演示数据"
          danger
          busy={resetting}
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => void doReset()}
          confirmTestId="confirm-reset-demo"
          extra={resetError ? <p className="form-error" role="alert">{resetError}</p> : undefined}
        />
      )}
    </div>
  );
}
