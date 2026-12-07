import type { Priority, Task, TaskStatus } from './types'

/** ボードの列。この順番で左から並べる。labelEn は列名の上に添える英字ラベル */
export const COLUMNS: { status: TaskStatus; label: string; labelEn: string }[] = [
  { status: 'todo', label: '未着手', labelEn: 'To Do' },
  { status: 'in_progress', label: '進行中', labelEn: 'In Progress' },
  { status: 'done', label: '完了', labelEn: 'Done' },
]

/**
 * タイトルの最大文字数（docs/spec.md の F-11, F-13）。
 * 入力欄の maxLength で使う。maxLength は JavaScript の文字列の長さ（UTF-16）で数えるので、絵文字などは1つで2文字になる。
 * バックエンドの入力チェック（Task.MAX_TITLE_LENGTH と @Size）も同じ数え方にしている。
 */
export const MAX_TITLE_LENGTH = 100

/** 優先度の表示名 */
export const PRIORITY_LABELS: Record<Priority, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

/**
 * カードを status ごとに分ける。
 * 受け取った順番（API の並び順）のまま入れるので、並べ替えはしない。
 */
export function groupByStatus(tasks: Task[]): Record<TaskStatus, Task[]> {
  const groups: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] }
  for (const task of tasks) {
    groups[task.status].push(task)
  }
  return groups
}

/**
 * 期限をボード用の「月/日」の形にする（例："2026-11-20" → "11/20"、"2027-01-05" → "1/5"）。
 *
 * new Date() を使うとタイムゾーンによって日付がずれることがあるので、文字列を分けて数値にする。
 * Number() で "01" が 1 になるので、頭の 0 は付かない。
 */
export function formatDueDate(dueDate: string): string {
  const [, month, day] = dueDate.split('-')
  return `${Number(month)}/${Number(day)}`
}

/** 説明文が入っているか。空白だけのときは入っていない扱いにする */
export function hasDescription(description: string | null): boolean {
  return description !== null && description.trim() !== ''
}

/**
 * カードを指定した列の指定した位置へ動かした、新しいカードの配列を返す（F-19, F-20）。
 * ドラッグ&ドロップしたときに、API の結果を待たずに画面を先に並べ替えるために使う。
 *
 * バックエンド（TaskService の move）と同じルールで、動かしたあとの列の position を 0, 1, 2… と振り直す。
 * 元の配列やカードは書き換えない（React の state は新しいものを作って入れ替えるため）。
 *
 * @param index 移動先の列の中での位置（0 始まり。動かすカード自身を除いた並びで数える）
 */
export function reorderTasks(
  tasks: Task[],
  id: number,
  status: TaskStatus,
  index: number,
): Task[] {
  const moving = tasks.find((task) => task.id === id)
  if (moving === undefined) return tasks

  // 動かすカードを一度抜いてから列ごとに分け、移動先の列の index の位置に入れる
  const groups = groupByStatus(tasks.filter((task) => task.id !== id))
  // status を追加すると、同じ項目は後に書いた方が勝つため更新される
  groups[status].splice(index, 0, { ...moving, status })  // status（項目名）: status（変数）が省略されている

  // 列ごとに position を振り直し、左の列から順に1つの配列に戻す
  // flatMap：列ごとの配列を作り、それをつなげて1つの配列にする
  return COLUMNS.flatMap((column) =>
    groups[column.status].map((task, i) =>
      task.position === i ? task : { ...task, position: i },
    ),
  )
}

/**
 * dnd-kit の id（列の id）を TaskStatus にする。列の id でなければ null。
 * dnd-kit の id は string | number なので、COLUMNS の中から同じ値を探して、型が確かな値を返す
 */
export function toStatus(id: string | number): TaskStatus | null {
  return COLUMNS.find((column) => column.status === id)?.status ?? null
}

/**
 * マウスの下のカード（over）の前後どちらに入るかから、列の中でカードが入る位置（index）を求める。
 * 返す index は、ドラッグしているカードを除いた並びで数える（moveTask・reorderTasks と同じ数え方）。
 *
 * @param overIndex   マウスの下のカードの、列の中の位置（ドラッグしているカードも含めた並びで数える）
 * @param isBelow     マウスがそのカードの真ん中より下にあるか。下なら、そのカードのあとに入る
 * @param activeIndex ドラッグしているカードが同じ列にあれば、その位置。別の列なら null
 */
export function getDropIndex(overIndex: number, isBelow: boolean, activeIndex: number | null): number {
  const index = isBelow ? overIndex + 1 : overIndex
  // 同じ列で、ドラッグしているカードより下に入るときは、そのカードを除くと1つ上に詰まるので1つ減らす
  return activeIndex !== null && activeIndex < index ? index - 1 : index
}
