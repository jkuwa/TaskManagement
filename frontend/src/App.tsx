import { Board } from './components/Board'

function App() {
  return (
    <>
      <header className="header">
        <p className="header-label" aria-hidden="true">
          Task Board
        </p>
        <h1>タスク管理ボード</h1>
      </header>
      <Board />
    </>
  )
}

export default App
