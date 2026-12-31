import { useEffect, useState, useRef } from 'react'
import { ArrowDownToLine, CheckCircle2, CircleAlert, RefreshCw, PackageCheck } from 'lucide-react'
import { t, language } from './i18n'
import type { UpdateRequest, UpdateStatus } from './update-types'
import { ws } from './workspace'
import './updates.css'

const problems = {
  invalid: '请填写有效的 GitHub 仓库或以 /inky-update.json 结尾的 HTTPS 地址。',
  network: '无法连接更新源，请检查网络和地址后重试。',
  untrusted: '更新清单签名无效或来源不可信。',
  corrupt: '文件不完整或校验失败，已停止更新。',
  disk: '无法写入更新文件，请检查存储空间和权限。',
  launch: '无法启动安装程序，当前版本仍可继续使用。',
} as const

const request = window.moye.updates
export function UpdatesPanel() {
  const [status, setStatus] = useState<UpdateStatus>()
  const [source, setSource] = useState('')
  const [auto, setAuto] = useState(false)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const epoch = useRef(0)
  useEffect(() => {
    let active = true
    const load = async () => {
      const stamp = epoch.current
      const s = await request({ op: 'status' })
      if (!active || stamp !== epoch.current) return
      setStatus((prev) => {
        if (!prev || prev.phase !== s.phase || prev.received !== s.received || prev.last !== s.last)
          return s
        return prev
      })
      if (stamp === 0) {
        setSource(s.source)
        setAuto(s.auto)
        epoch.current++
      }
    }
    void load().catch(ws.report)
    const timer = setInterval(() => void load().catch(ws.report), 350)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])
  if (!status) return <div className="quiet">{t('正在检查更新…')}</div>
  const { phase, release: r, version, portable, received, last, error, skipped } = status
  const changed = source.trim() !== status.source || auto !== status.auto
  const locked = pending || phase === 'installing' || phase === 'checking' || phase === 'downloading'
  const configure = { op: 'configure', source, auto } as const
  const run = async (operation: UpdateRequest) => {
    epoch.current++
    setPending(true)
    setSaved(false)
    try {
      if (changed && (operation.op === 'configure' || operation.op === 'check')) {
        const configured = await request(configure)
        setStatus(configured)
        if (configured.error) return
        setSource(configured.source)
        setAuto(configured.auto)
        if (operation.op === 'configure') {
          setSaved(true)
          return
        }
      }
      const res = await request(operation)
      setStatus(res)
    } catch (e) {
      ws.report(e)
    } finally {
      epoch.current++
      setPending(false)
    }
  }
  const install = async () => {
    if (ws.busy || ws.installing) return
    ws.installing = true
    let opened = false
    try {
      await ws.guard(async () => {
        const res = await request({ op: 'install' })
        setStatus(res)
        opened = res.phase === 'installing' && !res.error
      })
      if (opened) await window.moye.window('close')
    } finally {
      ws.installing = false
    }
  }
  const available =
    !changed &&
    r &&
    (phase === 'available' || phase === 'ready' || phase === 'downloading' || phase === 'installing')
  const label =
    phase === 'error' && error
      ? t(problems[error])
      : phase === 'checking'
        ? t('正在检查更新…')
        : phase === 'installing'
          ? t('正在验证并打开安装程序…')
          : phase === 'downloading'
            ? t('正在下载…')
            : phase === 'current'
              ? t('已是最新版本')
              : phase === 'available'
                ? t('发现新版本')
                : phase === 'ready'
                  ? t('安装包已验证')
                  : saved
                    ? t('已保存更新设置')
                    : skipped
                      ? t('已跳过版本') + ' ' + skipped
                      : status.source
                        ? t('更新源已就绪')
                        : t('尚未配置更新源')
  return (
    <section className="updater" data-phase={phase}>
      <div className="update-product">
        <span className="update-mark">
          <PackageCheck size={22} />
        </span>
        <div>
          <strong>Inky</strong>
          <div>
            {t('当前版本')} {version} · Windows x64 · {t(portable ? '免安装版' : '安装版')}
          </div>
        </div>
      </div>
      <label htmlFor="update-source">{t('更新源')}</label>
      <input
        id="update-source"
        spellCheck={false}
        type="url"
        aria-describedby="source-explain"
        maxLength={2048}
        placeholder="https://github.com/mrguangyong-arch/ink-markdown"
        value={source}
        disabled={locked}
        onChange={(e) => {
          setSource(e.target.value)
          setSaved(false)
          if (!e.target.value.trim()) setAuto(false)
        }}
      />
      <p id="source-explain">{t('填写 GitHub 仓库网址或 HTTPS 清单地址。留空时不联网检查。')}</p>
      <label className="update-auto">
        <input
          id="auto-check"
          type="checkbox"
          checked={auto}
          disabled={locked || !source.trim()}
          onChange={(e) => {
            setAuto(e.target.checked)
            setSaved(false)
          }}
        />
        {t('启动时自动检查，每天最多一次')}
      </label>
      <div className="update-result" role="status" aria-live="polite">
        {(!changed || phase === 'error') && (
          <strong className={error ? 'update-error' : ''}>
            {error ? (
              <CircleAlert size={16} />
            ) : locked ? (
              <RefreshCw size={15} />
            ) : phase === 'current' || phase === 'ready' ? (
              <CheckCircle2 size={16} />
            ) : null}
            {label}
            {available ? ' · ' + r.version : ''}
          </strong>
        )}
        {available && (
          <>
            <div className="update-notes">{r.notes[language]}</div>
            {phase === 'downloading' && <progress max={r.size} value={received} />}
            <p>
              {phase === 'downloading' ? Math.floor((received / r.size) * 100) + '% · ' : ''}
              {(r.size / 1048576).toFixed(1)} MB
            </p>
            {phase === 'ready' && (
              <p>
                {t('将先保存笔记并关闭 Inky。完成安装后可重新启动。')}{' '}
                {portable && t('这会安装新版 Inky，原免安装目录仍保留。')}
              </p>
            )}
          </>
        )}
        {!available && (
          <p>
            {!changed && last > 0
              ? t('最近检查') + ' ' + new Date(last).toLocaleString(language)
              : t('仅检查新版，下载和安装需手动确认。')}
          </p>
        )}
      </div>
      <div className="update-actions">
        {changed && (
          <button disabled={locked} onClick={() => void run(configure)}>
            {t('保存设置')}
          </button>
        )}
        {phase === 'downloading' || phase === 'checking' ? (
          <button onClick={() => void run({ op: 'cancel' })}>
            {t(phase === 'downloading' ? '取消下载' : '取消')}
          </button>
        ) : available ? (
          <>
            {phase === 'available' && (
              <button onClick={() => void run({ op: 'skip' })} disabled={locked}>
                {t('跳过此版本')}
              </button>
            )}
            <button disabled={locked} onClick={() => ws.show(null)}>
              {t('暂不更新')}
            </button>
            {phase === 'available' ? (
              <button
                className="update-primary"
                disabled={locked}
                onClick={() => void run({ op: 'download' })}
              >
                <ArrowDownToLine size={15} />
                {t('下载更新')}
              </button>
            ) : (
              <button className="update-primary" disabled={locked} onClick={() => void install()}>
                {t('保存并打开安装程序')}
              </button>
            )}
          </>
        ) : (
          <button
            className="update-primary"
            disabled={locked || !source.trim()}
            onClick={() => void run({ op: 'check' })}
          >
            {t(changed ? '保存并检查' : '检查更新')}
          </button>
        )}
      </div>
    </section>
  )
}
