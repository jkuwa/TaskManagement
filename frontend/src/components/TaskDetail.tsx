import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { Priority, SubtaskFields, Task, TaskFields } from '../types'
import { MAX_TITLE_LENGTH } from '../utils'
import { AddForm } from './AddForm'
import { SubtaskItem } from './SubtaskItem'

/** 入力が止まってから保存するまでの時間（ミリ秒） */
const SAVE_DELAY_MS = 500

type Props = {
  /** 開いたカード。入力欄の最初の値に使う */
  task: Task
  /** 直前の保存に失敗したか（Board が持っている） */
  hasSaveError: boolean
  /**
   * カードの内容の保存に失敗したままなら、保存できなかった値（なければ undefined）。
   * 開いたときの入力欄にはこの値を出し、最後に保存できた値（task）と違う項目に赤い枠を付ける
   */
  unsavedFields: TaskFields | undefined
  /** サブタスクの保存に失敗したままか（サブタスクの行に「未保存」を付けるため） */
  isSubtaskUnsaved: (id: number) => boolean
  /** 入力した内容を保存する処理（Board から渡される）。失敗しても例外は投げない */
  onSave: (fields: TaskFields) => Promise<void>
  /** カードを削除する処理（Board から渡される）。失敗しても例外は投げない */
  onDelete: () => Promise<void>
  /** サブタスクを追加する処理（Board から渡される）。失敗したときは例外を投げる（AddForm が「保存できませんでした」を出す） */
  onAddSubtask: (title: string) => Promise<void>
  /** サブタスクの内容と完了したかを保存する処理（Board から渡される）。失敗しても例外は投げない */
  onUpdateSubtask: (id: number, fields: SubtaskFields) => Promise<void>
  /** サブタスクを削除する処理（Board から渡される）。失敗しても例外は投げない */
  onDeleteSubtask: (id: number) => Promise<void>
  /** 詳細画面を閉じる処理（Board から渡される） */
  onClose: () => void
}

/** 入力欄の値。HTML の入力欄は「未設定」を空文字で表すので、null ではなく '' で持つ */
type FormValues = {
  title: string
  description: string
  dueDate: string
  priority: Priority | ''
}

/** 説明文は、空白だけなら入っていない扱い（null）にする。バックエンドも空白だけの説明文は null で保存する */
function normalizeDescription(description: string | null): string | null {
  return description === null || description.trim() === '' ? null : description
}

/** 保存できなかった値（unsaved）のうち、最後に保存できた値（saved）と違う項目を返す */
function changedFields(unsaved: TaskFields, saved: TaskFields): Set<keyof TaskFields> {
  const changed = new Set<keyof TaskFields>()
  if (unsaved.title !== saved.title) changed.add('title')
  if (normalizeDescription(unsaved.description) !== normalizeDescription(saved.description)) changed.add('description')
  if (unsaved.dueDate !== saved.dueDate) changed.add('dueDate')
  if (unsaved.priority !== saved.priority) changed.add('priority')
  return changed
}

/**
 * カードの詳細画面（ポップアップ）。見た目は mockup/index.html の <dialog> に合わせている。
 *
 * - タイトル・説明文・期限・優先度を編集できる
 * - 入力のたびに自動で保存する（［保存］ボタンはない）。通信が多くなりすぎないよう、
 *   入力が {@link SAVE_DELAY_MS} ミリ秒止まってから保存する。閉じるときは待たずにすぐ保存する
 * - タイトルが空のあいだは、タイトルだけ変更前の値で保存する。空のまま閉じたら変更前のタイトルに戻る
 * - ［閉じる］ボタン・Esc キー・外側のクリックで閉じる
 * - ［削除］ボタンで、確認してからカードを削除する（F-18）
 * - 保存に失敗したままのときは、入力欄に保存できなかった値を出し、保存できていない項目の入力欄に赤い枠を付ける。
 *   変更せずに閉じても、閉じるときに保存し直す
 * - サブタスクの一覧を表示し、［＋ サブタスクを追加］で追加できる（F-21）。
 *   チェックで完了・未完了を切り替え（F-22）、内容を押すと書き換えられる（F-26）、
 *   ゴミ箱のボタンで確認せずに削除できる（F-23。SubtaskItem）。
 *   サブタスクは入力欄の値（values）には持たず、Board から渡される task.subtasks をそのまま表示する
 *   （追加・更新・削除すると useTasks が一覧を更新し、新しい task が渡されてくる）
 */
export function TaskDetail({ task, hasSaveError, unsavedFields, isSubtaskUnsaved, onSave, onDelete, onAddSubtask, onUpdateSubtask, onDeleteSubtask, onClose }: Props) {
  // 保存に失敗したままなら、保存できなかった値から始める（開き直しても、入力した値が消えないように）
  const initial = unsavedFields ?? task
  const initialValues: FormValues = {
    title: initial.title,
    description: initial.description ?? '', // ??：左が null か undefined なら右の値を使う
    dueDate: initial.dueDate ?? '',
    priority: initial.priority ?? '',
  }
  // useState・useRef に渡した最初の値は、最初の描画のときだけ使われる（再描画で initialValues が作り直されても変わらない）
  const [values, setValues] = useState<FormValues>(initialValues)
  // 保存できていない項目（赤い枠を付ける）
  const unsaved = unsavedFields === undefined ? new Set<keyof TaskFields>() : changedFields(unsavedFields, task)

  // useRef：再描画しても値が保たれ、変えても再描画されない入れ物。画面に出さない値を入れておく
  const dialogRef = useRef<HTMLDialogElement>(null)
  // 保存待ちのタイマー。入力のたびに前のタイマーを取り消して、新しく待ち直す
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 保存待ちの内容（まだ送っていない最新の入力）
  // 保存に失敗したままのカードは、保存できなかった値を最初から保存待ちに入れておく。
  // 変更せずに閉じても、閉じるときの flush で保存し直される
  const pendingRef = useRef<FormValues | null>(unsavedFields === undefined ? null : initialValues)
  // 最後に保存できたタイトル。タイトルを空にしたときは、これを代わりに送る
  const savedTitleRef = useRef(task.title)
  // 保存の順番待ち。前の保存が終わってから次を送り、古い内容があとから届いて上書きするのを防ぐ
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  // 外側でマウスを押したか（外側のクリックで閉じる判定に使う）
  const pressedOutsideRef = useRef(false)

  // 開いたときに、<dialog> をポップアップとして表示する。
  // 開発中は StrictMode で2回実行されるので、すでに開いていたら何もしない
  // showModal：ブラウザのdialog用メソッド。これでモーダルを開くと、背景を暗くしたり、Escで閉じる機能も持つ。
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  // 詳細画面が消えるとき（アンマウント）に、保存待ちのタイマーを解除する。
  // useEffect が返す関数（クリーンアップ）は、部品が画面から消えるときに呼ばれる。
  // 解除しないと、消えたあとにタイマーが動いて保存が送られてしまう
  // （［閉じる］や［削除］では先に flush でタイマーを止めているので、それ以外の消え方への備え）
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  /** 保存待ちの内容があれば、順番待ちの最後に保存を足す */
  function flush() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingRef.current
    if (pending === null) return
    pendingRef.current = null

    const title = pending.title.trim()
    const fields: TaskFields = {
      // タイトルが空なら保存しない（変更前のタイトルのまま送る）
      title: title === '' ? savedTitleRef.current : title,
      description: pending.description === '' ? null : pending.description,
      dueDate: pending.dueDate === '' ? null : pending.dueDate,
      priority: pending.priority === '' ? null : pending.priority,
    }
    savedTitleRef.current = fields.title
    queueRef.current = queueRef.current.then(() => onSave(fields))
  }

  /** 入力した項目を画面に反映し、少し待ってから保存する */
  function change(patch: Partial<FormValues>) {
    // Partial<型>：すべての項目を省略できるようにした型。変えた項目だけを渡せる
    const next = { ...values, ...patch }  // 入力内容を上書きしたカードの詳細画面の値
    setValues(next)
    pendingRef.current = next
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  /**
   * <dialog> が閉じたときに呼ばれる（［閉じる］・Esc・外側のクリックのどれでも）。
   * 保存待ちの内容をすぐに保存してから、Board に閉じたことを伝える
   */
  function handleClose() {
    flush()
    onClose()
  }

  /**
   * ［削除］を押したときに呼ばれる。確認で「OK」を選んだときだけ削除する（F-18）。
   *
   * 削除の前に、保存待ちの入力をすぐに送り（flush）、すべての保存が終わるのを待つ。
   * - 待たないと、削除したあとに消えたカードへ保存が届いて、「保存できませんでした」が出る
   * - 入力を捨てずに送っておくので、削除に失敗しても入力した内容は残る
   */
  async function handleDelete() {
    // confirm：ブラウザの確認ダイアログを出す。「OK」なら true、「キャンセル」なら false
    if (!window.confirm('このカードを削除しますか？')) return

    flush()
    await queueRef.current
    // 削除できたら Board がこのカードを一覧から取り除くので、詳細画面も消える
    onDelete()
  }

  /** マウスの位置が詳細画面の外側（背景）か */
  function isOutside(event: MouseEvent<HTMLDialogElement>) {
    const dialog = event.currentTarget
    // ポップアップの外側（背景）をクリックしても、イベントの target は <dialog> 自身になる。
    // 中の入力欄などをクリックしたときは target がその要素になるので、ここで外側ではないと分かる
    if (event.target !== dialog) return false
    const rect = dialog.getBoundingClientRect()
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
  }

  // 入力欄で文字を選択しながら外までドラッグしたときに閉じないよう、押した位置も外側のときだけ閉じる
  function handleMouseDown(event: MouseEvent<HTMLDialogElement>) {
    pressedOutsideRef.current = isOutside(event)
  }

  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    if (pressedOutsideRef.current && isOutside(event)) {
      event.currentTarget.close()
    }
    pressedOutsideRef.current = false
  }

  return (
    // onMouseDown / onClick は「詳細画面の外側（背景）をクリックしたら閉じる」ためのもの。
    // キーボードでは Esc キーで同じように閉じられる（<dialog> の標準の動き）ので、
    // キーボード用のイベントがないという jsx-a11y の指摘は、ここでは当てはまらない
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}  // React が、この <dialog> を dialogRef.current に入れてくれる
      className="detail"
      aria-label="カードの詳細"
      onClose={handleClose}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    >
      <div className="detail-form">
        <label className="field">
          <span className="field-label">タイトル</span>
          <input
            type="text"
            className={unsaved.has('title') ? 'is-unsaved' : undefined}
            value={values.title}
            onChange={(event) => change({ title: event.target.value })}
            maxLength={MAX_TITLE_LENGTH}
          />
        </label>
        <label className="field">
          <span className="field-label">説明文</span>
          <textarea
            rows={5}
            className={unsaved.has('description') ? 'is-unsaved' : undefined}
            value={values.description}
            onChange={(event) => change({ description: event.target.value })}
            placeholder="説明を入力（任意）"
          />
        </label>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="detail-due">
              期限
            </label>
            <div className="due-input">
              <input
                id="detail-due"
                type="date"
                className={unsaved.has('dueDate') ? 'is-unsaved' : undefined}
                value={values.dueDate}
                onChange={(event) => change({ dueDate: event.target.value })}
              />
              {values.dueDate !== '' && (
                <button type="button" className="btn btn-text" onClick={() => change({ dueDate: '' })}>
                  解除
                </button>
              )}
            </div>
          </div>
          <label className="field">
            <span className="field-label">優先度</span>
            <select
              className={unsaved.has('priority') ? 'is-unsaved' : undefined}
              value={values.priority}
              // select の値は文字列になるので、Priority | '' として扱う
              onChange={(event) => change({ priority: event.target.value as Priority | '' })}
            >
              <option value="">なし</option>
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </label>
        </div>
        {/* fieldset：関係する入力欄をまとめる枠。legend がまとまりの名前になる */}
        <fieldset className="field subtasks">
          <legend className="field-label">サブタスク</legend>
          {task.subtasks.length > 0 && (
            <ul className="subtask-list">
              {task.subtasks.map((subtask) => (
                <li key={subtask.id}>
                  <SubtaskItem
                    subtask={subtask}
                    // 「未保存」の表示を行うかどうかを判定する
                    isUnsaved={isSubtaskUnsaved(subtask.id)}
                    onUpdate={(fields) => onUpdateSubtask(subtask.id, fields)}
                    onDelete={() => onDeleteSubtask(subtask.id)}
                  />
                </li>
              ))}
            </ul>
          )}
          <AddForm
            buttonLabel="＋ サブタスクを追加"
            inputLabel="サブタスクの内容"
            placeholder="内容を入力"
            onAdd={onAddSubtask}
          />
        </fieldset>
        {hasSaveError && <p className="form-error">保存できませんでした</p>}
        <div className="detail-actions">
          <button type="button" className="btn btn-danger" onClick={handleDelete}>
            削除
          </button>
          {/* close イベント → dialog の onClose が呼ばれる */}
          <button type="button" className="btn" onClick={() => dialogRef.current?.close()}>
            閉じる
          </button>
        </div>
      </div>
    </dialog>
  )
}
