import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import EmptyState from './EmptyState.jsx'

/**
 * Shared empty page: page-head title + EmptyState + "Browse" action.
 *
 * PR #18 dedup — Liked and Library rendered this same block, differing
 * only in the locale keys. Props are already-translated strings so the
 * call sites stay one-liners.
 */
export default function PageEmptyState({ title, emptyTitle, emptyMessage }) {
  const { t } = useI18n()
  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{title}</h1>
      </div>
      <EmptyState
        title={emptyTitle}
        message={emptyMessage}
        action={<Link className="btn btn-primary" to="/search">{t('search.browse')}</Link>}
      />
    </div>
  )
}
