import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { CollisionDetection, DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/core'
import { hasSortableData } from '@dnd-kit/sortable'
import { useState } from 'react'
import { useTasks } from '../hooks/useTasks'
import type { DropTarget } from '../hooks/useTasks'
import { COLUMNS, getDropIndex, groupByStatus, toStatus } from '../utils'
import { CardContent } from './Card'
import { Column } from './Column'
import { TaskDetail } from './TaskDetail'

/**
 * ドラッグ中に、マウスの下にあるもの（over）を決める（dnd-kit の collisionDetection）。
 *
 * 1. マウスが入っている列を探す（pointerWithin。列の id は status）
 * 2. その列のカード（ドラッグしているカードを除く）のうち、真ん中がマウスに一番近いカードを over にする
 *   closestCenter：ドラッグしているものの真ん中と、各要素の真ん中との距離を測り、近い順に並べて返す。その先頭[0]をevent.overに設定する。
 *   （比べる位置を、ドラッグしているカードではなくマウスの位置にする）。
 *    カードとカードのすき間や、一番下のカードより下にマウスがあっても、近いカードが選ばれる
 * 3. その列にほかのカードがないときは、列を over にする
 */
const detectCollision: CollisionDetection = (args) => {
  const columns = pointerWithin({
    ...args,
    // args.droppableContainers：useDroppable（列）やuseSortable（カード）で登録した要素の一覧から、列のみを抽出
    droppableContainers: args.droppableContainers.filter((container) => toStatus(container.id) !== null),
  })
  const column = columns[0]
  // args.pointerCoordinates：マウスの位置
  if (column === undefined || args.pointerCoordinates === null) return []

  const cards = args.droppableContainers.filter(
    (container) =>
      container.id !== args.active.id &&
      hasSortableData(container) &&  // sortableのデータ（カード）のみ
      container.data.current.sortable.containerId === column.id,  // 1で取得した列と一致するものを抽出
  )
  if (cards.length === 0) return [column]

  // closestCenter は collisionRect（ふつうはドラッグしているカードの位置）と比べるので、マウスの位置の点を渡す
  const { x, y } = args.pointerCoordinates
  const pointerRect = { top: y, bottom: y, left: x, right: x, width: 0, height: 0 }
  return closestCenter({ ...args, collisionRect: pointerRect, droppableContainers: cards })
}

/**
 * ドラッグ中のイベントから、カードが入る場所を求める。列の上にないときは null。
 *
 * - over が列のとき（その列にほかのカードがない）：一番上（0）に入る
 * - over がカードのとき：マウスがそのカードの真ん中より上なら前、下ならあとに入る。
 *   カードの列と位置は、Column の SortableContext と Card の useSortable で dnd-kit が覚えている値を使う
 * - マウスの高さ：ドラッグを始めたときの位置（activatorEvent）＋ そこから動いた量（delta）
 */
function getDropTarget(event: DragMoveEvent | DragEndEvent): DropTarget | null {
  const { active, over, activatorEvent, delta } = event
  if (over === null) return null

  // overが列のとき
  const columnStatus = toStatus(over.id)
  if (columnStatus !== null) return { status: columnStatus, index: 0 }

  // hasSortableData：over と active が useSortable のもの（sortable の値を持っている）かを確かめる。
  // 確かめたあとは、TypeScript も data.current.sortable があると分かってくれる
  if (!hasSortableData(over) || !hasSortableData(active)) return null
  // activatorEvent は Event 型なので、マウスのイベント（PointerEvent も MouseEvent の一種）かを確かめてから clientY を使う
  if (!(activatorEvent instanceof MouseEvent)) return null

  const status = toStatus(over.data.current.sortable.containerId)
  if (status === null) return null
  const pointerY = activatorEvent.clientY + delta.y
  const isBelow = pointerY > over.rect.top + over.rect.height / 2
  // ドラッグしているカードが同じ列にあれば、その位置（getDropIndex で、そのカードを除いた並びに直すため）
  const activeSortable = active.data.current.sortable
  const activeIndex = activeSortable.containerId === status ? activeSortable.index : null
  return { status, index: getDropIndex(over.data.current.sortable.index, isBelow, activeIndex) }
}

/**
 * ボード画面。画面を開いたときにカードを読み込み、3つの列に分けて表示する。
 * 各列からカードを追加でき、カードをクリックすると詳細画面を開いて編集できる。
 * カードをドラッグ&ドロップすると、別の列や同じ列の別の位置へ移動できる（F-19, F-20）。
 * 詳細画面の［削除］でカードを削除できる（F-18）。
 *
 * カードの読み込み・追加・更新・移動・削除は useTasks（hooks/useTasks.ts）に任せ、
 * この部品は表示と、詳細画面の開け閉め、ドラッグ&ドロップの操作だけを受け持つ。
 */
export function Board() {
  const {
    state,
    hasSaveError,
    hasUnsavedChanges,
    hasSaveErrorFor,
    getUnsavedFields,
    isSubtaskUnsaved,
    resaveUnsavedSubtasks,
    addTask,
    saveTask,
    moveTask,
    deleteTask,
    addSubtask,
    updateSubtask,
    deleteSubtask,
  } = useTasks()
  // 詳細画面を開いているカードの id。閉じているときは null
  const [openId, setOpenId] = useState<number | null>(null)
  // ドラッグしているカードの id。ドラッグしていないときは null
  const [activeId, setActiveId] = useState<number | null>(null)
  // ドラッグ中に、カードが入る場所（線を出す場所）。列の上にないときは null
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  // ドラッグの始め方（dnd-kit のセンサー）。マウスで 5px 以上動かしたらドラッグを始める。
  // 5px 未満ならクリックとして扱われ、今まで通り詳細画面が開く。
  // フックなので、下の「読み込み中」などの return より前に書く（フックは毎回同じ順番で呼ぶ決まり）
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  )

  if (state.kind === 'loading') {
    return <p className="message">読み込み中…</p>
  }
  if (state.kind === 'error') {
    return <p className="message message-error">データを読み込めませんでした</p>
  }

  /** 詳細画面の［削除］：削除できたら詳細画面を閉じる。失敗したときは開いたままにする */
  async function handleDelete(id: number) {
    if (await deleteTask(id)) setOpenId(null)
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveId(Number(event.active.id))
  }

  // マウスが動くたびに呼ばれる。線を出す場所が変わったときだけ state を変える（同じなら再描画しない）
  function handleDragMove(event: DragMoveEvent) {
    const target = getDropTarget(event)
    setDropTarget((prev) =>
      prev?.status === target?.status && prev?.index === target?.index ? prev : target,
    )
  }

  function handleDragEnd(event: DragEndEvent) {
    const target = getDropTarget(event)
    setActiveId(null)
    setDropTarget(null)
    if (target !== null) moveTask(Number(event.active.id), target)
  }

  // Esc キーなどでドラッグを取りやめたとき
  function handleDragCancel() {
    setActiveId(null)
    setDropTarget(null)
  }

  // groupByStatus：カードをステータス別に分ける
  const groups = groupByStatus(state.tasks)
  // 詳細画面を開いているカード。見つからなければ undefined
  const openTask = state.tasks.find((task) => task.id === openId)
  // ドラッグしているカード。ドラッグしていなければ undefined
  const activeTask = state.tasks.find((task) => task.id === activeId)
  return (
    <>
      {/* 詳細画面を閉じたあとに保存に失敗したときも分かるように、ボードの上にも表示する */}
      {hasSaveError && openTask === undefined && (
        <p className="message message-error">保存できませんでした</p>
      )}
      {/*
        DndContext：この中の要素でドラッグ&ドロップができるようになる（dnd-kit）
        - collisionDetection：マウスの下にあるもの（over）の決め方。detectCollision（上で定義）を使う
        - onDragStart / onDragMove / onDragEnd / onDragCancel：ドラッグの始め・途中・終わり・取りやめで呼ばれる
      */}
      <DndContext
        sensors={sensors}
        collisionDetection={detectCollision}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <main className="board">
          {COLUMNS.map((column) => (
            <Column
              key={column.status}
              status={column.status}
              label={column.label}
              labelEn={column.labelEn}
              tasks={groups[column.status]}
              activeId={activeId}
              dropIndex={dropTarget?.status === column.status ? dropTarget.index : null}
              hasUnsavedChanges={hasUnsavedChanges}
              // AddForm で［追加］したとき（onAdd(title) が呼ばれたとき）に addTask が実行される
              onAdd={(title) => addTask(column.status, title)}
              // {(id) => setOpenId(id)} の略。setOpenId(id) とすると描画のたびにすぐ実行されてしまう。
              onOpen={setOpenId}
            />
          ))}
        </main>
        {/*
          DragOverlay：ドラッグ中にマウスについてくるカード。元の場所のカードは動かさず、薄く表示しておく。
          dropAnimation={null}：落としたときに元の場所へ戻るアニメーションを付けない（すぐ新しい場所に並ぶため）
        */}
        <DragOverlay dropAnimation={null}>
          {activeTask && (
            <div className={hasUnsavedChanges(activeTask) ? 'card card-overlay has-unsaved' : 'card card-overlay'}>
              <CardContent task={activeTask} hasUnsaved={hasUnsavedChanges(activeTask)} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {openTask && (
        <TaskDetail
          // key を変えると React は別の部品として作り直すので、別のカードを開くと入力欄が初期化される
          key={openTask.id}
          task={openTask}
          // 詳細画面には、開いたカードの失敗があるときだけ「保存できませんでした」を出す
          hasSaveError={hasSaveErrorFor(openTask)}
          unsavedFields={getUnsavedFields(openTask.id)}
          isSubtaskUnsaved={isSubtaskUnsaved}
          onSave={(fields) => saveTask(openTask.id, fields)}
          onDelete={() => handleDelete(openTask.id)}
          onAddSubtask={(title) => addSubtask(openTask.id, title)}
          onUpdateSubtask={(id, fields) => updateSubtask(openTask.id, id, fields)}
          onDeleteSubtask={(id) => deleteSubtask(openTask.id, id)}
          onClose={() => {
            // カードの内容は TaskDetail が閉じるときに保存し直す。サブタスクはここで送り直す
            resaveUnsavedSubtasks(openTask.id)
            setOpenId(null)
          }}
        />
      )}
    </>
  )
}
