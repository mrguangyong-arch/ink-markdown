import { useEffect, useState } from 'react'
import { History, Files, Archive, FolderOpen, FileText, Trash2 } from 'lucide-react'
import { t, language } from './i18n'
import { parent, type Protection, type SnapshotKind } from './shared'
import { ws, message } from './workspace'

const api = window.moye
export function bytes(value: number) {
  if (value < 1024) return value + ' B'
  return value < 1048576 ? (value / 1024).toFixed(1) + ' KB' : (value / 1048576).toFixed(1) + ' MB'
}
const date = (time: number) => new Date(time).toLocaleString(language)
const tabs = [
  ['history', '历史版本', History],
  ['draft', '恢复草稿', Files],
  ['backups', '文档库备份', Archive],
] as const

export function SafetyPanel({ initial }: { initial: SnapshotKind | 'backups' }) {
  const [tab, setTab] = useState(initial)
  const [data, setData] = useState<Protection>()
  const [selected, select] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [preview, setPreview] = useState<{ id: string; text: string }>()
  const [error, setError] = useState('')
  async function refresh() {
    setData(await api.protection(ws.current))
  }
  useEffect(() => {
    refresh().catch((e) => setError(message(e)))
  }, [])
  const items = data ? (tab === 'draft' ? data.drafts : data.history) : []
  const current = items.find((x) => x.id === selected) || items[0]
  const id = current?.id
  useEffect(() => {
    setConfirm(false)
    if (tab === 'backups' || !id) return
    let stale = false
    api
      .preview(tab, id)
      .then((text) => {
        if (!stale) setPreview({ id, text })
      })
      .catch((e) => {
        if (!stale) ws.report(e)
      })
    return () => {
      stale = true
    }
  }, [tab, id])
  const act = (fn: () => Promise<void>) =>
    ws.guard(async () => {
      setError('')
      await fn()
      await refresh()
    })
  return (
    <div className="safety">
      <div className="segmented safety-tabs">
        {tabs.map(([key, title, Glyph]) => (
          <button
            key={key}
            disabled={ws.busy}
            className={tab === key ? 'on' : ''}
            aria-pressed={tab === key}
            onClick={() => {
              select('')
              setTab(key)
            }}
          >
            <Glyph />
            {t(title)}
            {key === 'draft' && !!data?.drafts.length ? ' · ' + data.drafts.length : ''}
          </button>
        ))}
      </div>
      {data?.unreadableDrafts && <p role="alert">{t('部分草稿无法读取，已保留原记录。')}</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p className="quiet">{t('正在读取…')}</p>
      ) : tab === 'backups' ? (
        <>
          <p className="explain">
            {t('本机备份包含 Markdown、图片、收藏和最近记录。恢复时新建文件夹并打开，不覆盖原件。')}
          </p>
          <label className="check-line">
            <input
              type="checkbox"
              checked={data.auto}
              disabled={ws.busy}
              onChange={(e) => {
                const on = e.target.checked
                setData({ ...data, auto: on })
                void act(async () => {
                  try {
                    await api.autoBackup(on)
                  } catch (e) {
                    setData(data)
                    throw e
                  }
                })
              }}
            />
            {t('每天首次修改时自动备份，保留最近 7 份')}
          </label>
          {data.error && <p role="alert">{data.error}</p>}
          <div className="results backup-list">
            {data.backups.map((item) => (
              <div className="result" key={item.id}>
                <Archive size={17} />
                <span>
                  <b>{date(item.time)}</b>
                  <small>
                    {item.automatic ? t('自动') : t('手动')} · {item.count}
                    {t('个文件')} · {bytes(item.bytes)}
                  </small>
                </span>
                <button
                  className="text-btn"
                  disabled={ws.busy}
                  onClick={() => ws.restoreBackup(item.id)}
                >
                  {t('恢复到新文件夹…')}
                </button>
              </div>
            ))}
            {!data.backups.length && <div className="quiet">{t('当前文档库还没有备份')}</div>}
          </div>
          <div className="modal-actions">
            <button onClick={() => api.revealBackups().catch(ws.report)}>
              <FolderOpen size={15} />
              {t('打开备份目录')}
            </button>
            <button
              className="primary"
              disabled={ws.busy}
              onClick={() =>
                act(async () => {
                  await api.backup()
                  ws.say(t('备份已保存'))
                })
              }
            >
              {t('立即备份')}
            </button>
          </div>
        </>
      ) : !current ? (
        <div className="quiet">{tab === 'history' ? t('还没有历史版本') : t('没有待恢复的草稿')}</div>
      ) : (
        <>
          <p className="explain">
            {tab === 'draft'
              ? t('检测到未保存的修改，可先预览再恢复。')
              : t('保存前会保留最近 30 个版本，恢复副本不会覆盖当前文档。')}
          </p>
          <div className="version-view">
            <div className="version-list">
              {items.map((item) => (
                <button
                  className={'result' + (id === item.id ? ' hover' : '')}
                  key={item.id}
                  aria-pressed={id === item.id}
                  onClick={() => select(item.id)}
                  title={item.path}
                >
                  <span>
                    <b>{date(item.time)}</b>
                    <small>{item.path}</small>
                  </span>
                </button>
              ))}
            </div>
            <pre aria-label={t('预览')}>
              {preview?.id === id ? preview.text || t('文档为空') : t('正在读取…')}
            </pre>
          </div>
          <div className="modal-actions">
            {tab === 'draft' && (
              <button
                className={confirm ? 'destructive' : 'danger'}
                disabled={ws.busy}
                onClick={() => {
                  if (!confirm) return setConfirm(true)
                  void act(async () => {
                    await api.discard(id)
                    setConfirm(false)
                    select('')
                  })
                }}
              >
                <Trash2 size={14} />
                {confirm ? t('确认丢弃') : t('丢弃草稿')}
              </button>
            )}
            <button
              className="primary"
              disabled={ws.busy || preview?.id !== id}
              onClick={() => ws.recover(tab, id)}
            >
              <FileText size={15} />
              {t('恢复为副本')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function DiagnosticsPanel() {
  const [details, setDetails] = useState(''),
    [note, setNote] = useState('')
  useEffect(() => {
    api.diagnostics().then(setDetails).catch(ws.report)
  }, [])
  return (
    <>
      <p className="explain">
        {t('诊断只包含版本、环境和本次会话的操作类型，不含正文、路径或更新地址。')}
      </p>
      <pre className="diagnostics">{details}</pre>
      <label className="feedback-label">
        {t('反馈内容（可选）')}
        <textarea
          maxLength={4000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('请描述遇到的问题，避免填写个人信息。')}
        />
      </label>
      <div className="modal-actions">
        <small>{t('仅保存到本机，不会自动发送。')}</small>
        <button
          className="primary"
          disabled={!details || ws.busy}
          onClick={() =>
            ws.guard(async () => {
              if (await api.feedback(details + (note ? '\n\n' + note : ''))) ws.say(t('诊断已保存'))
            })
          }
        >
          {t('导出诊断…')}
        </button>
      </div>
    </>
  )
}

export function MovePanel({ file, dir }: { file: string; dir?: string }) {
  const targets = ['', ...ws.entries.filter((e) => e.folder).map((e) => e.path)].filter(
    (x) => x !== parent(file),
  )
  const [folder, setFolder] = useState(dir ?? targets[0])
  const [images, setImages] = useState(false)
  return (
    <>
      <p className="move-source" title={file}>
        {file}
      </p>
      <select
        className="name-field"
        aria-label={t('目标文件夹')}
        value={folder}
        onChange={(e) => setFolder(e.target.value)}
      >
        {targets.map((target) => (
          <option key={target} value={target}>
            {target || t('文档库根目录')}
          </option>
        ))}
      </select>
      <p className="explain">{t('会更新库内受支持的相对链接。若有同名文件，将停止移动。')}</p>
      <label className="check-line">
        <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} />
        {t('复制引用的本地图片，保留原图')}
      </label>
      <div className="modal-actions">
        <button onClick={() => ws.show(null)}>{t('取消')}</button>
        <button
          className="primary"
          disabled={!targets.length || ws.busy}
          onClick={() => ws.move(file, folder, images)}
        >
          {t('移动')}
        </button>
      </div>
    </>
  )
}
