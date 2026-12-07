import { useSortable } from '@dnd-kit/sortable'
import { AlignLeft, Clock, SquareCheckBig, TriangleAlert } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { Task } from '../types'
import { PRIORITY_LABELS, formatDueDate, hasDescription } from '../utils'

type Props = {
  task: Task
  /** 保存に失敗したままの変更（カードの内容かサブタスク）があるか。あれば警告のアイコンと赤い枠を付ける */
  hasUnsaved: boolean
  /** カードをクリックしたときの処理（詳細画面を開く） */
  onOpen: () => void
}

/**
 * ボード上のカード1枚。
 * タイトルと、設定されている項目（優先度・期限・説明文アイコン）だけを表示する。
 * クリック（またはキーボードで選んで Enter / スペース）で詳細画面を開く。
 * マウスでドラッグすると、別の列や同じ列の別の位置へ動かせる（F-19, F-20）。
 * 保存に失敗したままの変更があるときは、警告のアイコンと赤い枠を付けて、どのカードを直せばよいか分かるようにする。
 */
export function Card({ task, hasUnsaved, onOpen }: Props) {
  // useSortable：並べ替えのできる一覧（Column の SortableContext）の中で、この要素をドラッグできるようにする（dnd-kit）。
  // ドラッグできるだけでなく、ほかのカードを落とす目印にもなり、一覧の中の位置（index）を dnd-kit が覚えてくれる。
  // Board はこの位置を使って、カードが入る位置を求める
  // - setNodeRef：ドラッグできる要素を dnd-kit に教えるための ref
  // - attributes：読み上げソフト向けの属性（role・tabIndex・aria-* など）
  // - listeners：ドラッグを始めるためのイベント（onPointerDown）
  // - isDragging：このカードをドラッグしている最中か
  // useSortableで返ってくるオブジェクトから、該当する値をそれぞれの変数に入れる
  // useSortable は、ドラッグ中にほかのカードをずらして場所を空けるための transform も返すが、使わない。
  // カードは動かさず、入る位置に線を出す見た目にしている（F-19, F-20）
  const { setNodeRef, attributes, listeners, isDragging } = useSortable({ id: task.id })

  // <div> はもともと押せる要素ではないので、キーボードでも開けるようにする
  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault() // スペースでページがスクロールするのを止める
      onOpen()
    }
  }

  return (
    // role="button"：読み上げソフトなどに「押せるもの」と伝える
    // tabIndex={0}：Tab キーで選べるようにする
    //   この2つは attributes にも同じ値が入っているが、lint は {...attributes} の中身を見られないので明示する。
    //   <button> にしないのは、中に <p> や <div> を入れられないため
    // ドラッグ中は元の場所のカードを薄く表示する（マウスについてくるのは Board の DragOverlay）
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      // 保存に失敗したままの変更があれば has-unsaved を足して、赤い枠を付ける
      className={['card', isDragging && 'is-dragging', hasUnsaved && 'has-unsaved'].filter(Boolean).join(' ')}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
    >
      <CardContent task={task} hasUnsaved={hasUnsaved} />
    </div>
  )
}

/**
 * カードの中身（タイトルと、設定されている項目）。
 * サブタスクがあるときは、進み具合（完了の数/全部の数）も表示する（F-24）。
 * ボード上のカードと、ドラッグ中にマウスについてくるカード（Board の DragOverlay）の両方で使う。
 */
export function CardContent({ task, hasUnsaved = false }: { task: Task; hasUnsaved?: boolean }) {
  const showDescIcon = hasDescription(task.description)
  const subtaskTotal = task.subtasks.length
  const subtaskDone = task.subtasks.filter((subtask) => subtask.done).length
  const hasMeta = task.priority !== null || task.dueDate !== null || subtaskTotal > 0 || showDescIcon

  return (
    <>
      <div className="card-heading">
        <p className="card-title">{task.title}</p>
        {hasUnsaved && (
          <span className="unsaved-icon" title="保存できていない変更があります" aria-label="保存できていない変更があります">
            <TriangleAlert size={16} aria-hidden="true" />
          </span>
        )}
      </div>
      {hasMeta && (
        <div className="card-meta">
          {task.priority && (
            <span className={`badge badge-${task.priority}`}>{PRIORITY_LABELS[task.priority]}</span>
          )}
          {/* 「期限」の文字は時計のアイコンで表し、読み上げ用には見えない文字で残す */}
          {task.dueDate && (
            <span className="due" title="期限">
              <Clock size={14} aria-hidden="true" />
              <span className="visually-hidden">期限</span>
              <span>{formatDueDate(task.dueDate)}</span>
            </span>
          )}
          {/* サブタスクが0件のときは出さない。全部完了したら is-complete で色を変える */}
          {subtaskTotal > 0 && (
            <span
              className={subtaskDone === subtaskTotal ? 'subtask-progress is-complete' : 'subtask-progress'}
              title="サブタスクの進み具合"
              aria-label={`サブタスク ${subtaskTotal}件中${subtaskDone}件完了`}
            >
              <SquareCheckBig size={14} aria-hidden="true" />
              {subtaskDone}/{subtaskTotal}
            </span>
          )}
          {showDescIcon && (
            <span className="desc-icon" title="説明文あり" aria-label="説明文あり">
              <AlignLeft size={14} aria-hidden="true" />
            </span>
          )}
        </div>
      )}
    </>
  )
}
