import { Link } from 'react-router-dom';
import { ToolIcon } from '../../app/shared';
import type { BookItem, CinemaItem } from '../../app/shared';
import { HomeCard } from './HomeCard';

type MoviePick = Partial<CinemaItem> & { id: string; title: string };
type BookPick = Partial<BookItem> & { id: string; title: string };

type HomeRecommendationsCardProps = {
  movie: MoviePick | null;
  book: BookPick | null;
  movieCount: number;
  bookCount: number;
  onRerollMovie: () => void;
  onRerollBook: () => void;
  onMarkMovieWatched: (id: string) => void;
  onStartBook: (id: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

export function HomeRecommendationsCard({
  movie, book, movieCount, bookCount, onRerollMovie, onRerollBook, onMarkMovieWatched, onStartBook, collapsed, onToggleCollapsed,
}: HomeRecommendationsCardProps) {
  return (
    <HomeCard title="Günün Önerileri" icon="spark" className="home-recommendations-card" collapsed={collapsed} onToggleCollapsed={onToggleCollapsed}>
      <div className="home-picks">
        <div className="home-pick">
          {movie?.coverUrl ? (
            <img className="home-pick-cover" src={movie.coverUrl} alt="" loading="lazy" />
          ) : (
            <div className="home-pick-cover placeholder" aria-hidden="true"><ToolIcon name="movie" className="tool-icon" /></div>
          )}
          <div className="home-pick-copy">
            <span className="home-pick-label">Bugünün filmi</span>
            <strong className="home-pick-title">{movie ? movie.title : 'İzleyeceğin film yok'}</strong>
            <span className="home-muted-line">
              {movie
                ? [movie.year, movie.genre].filter(Boolean).join(' • ') || 'Ayrıntı yok'
                : 'Sinema\'daki "İzleyeceğim" listesine film ekleyince burada öneri çıkar.'}
            </span>
            <div className="home-pick-actions">
              {movie ? (
                <button type="button" className="secondary-btn home-btn slim" onClick={() => onMarkMovieWatched(movie.id)}>İzledim</button>
              ) : null}
              <Link to="/sinema" className="home-link-btn">Sinema'da aç</Link>
            </div>
          </div>
          <button
            type="button"
            className="home-icon-btn home-pick-reroll"
            onClick={onRerollMovie}
            disabled={movieCount < 2}
            aria-label="Başka bir film öner"
            title={movieCount < 2 ? 'Yeni öneri için en az iki film gerekli' : 'Başka bir film öner'}
          >
            <ToolIcon name="refresh" className="tool-icon" />
          </button>
        </div>
        <div className="home-pick">
          {book?.coverUrl ? (
            <img className="home-pick-cover" src={book.coverUrl} alt="" loading="lazy" />
          ) : (
            <div className="home-pick-cover placeholder" aria-hidden="true"><ToolIcon name="books" className="tool-icon" /></div>
          )}
          <div className="home-pick-copy">
            <span className="home-pick-label">Bu haftanın kitabı</span>
            <strong className="home-pick-title">{book ? book.title : 'Okuyacağın kitap yok'}</strong>
            <span className="home-muted-line">
              {book
                ? [book.author, book.category].filter(Boolean).join(' • ') || 'Ayrıntı yok'
                : 'Kitaplık\'taki "Okuyacağım" listesine kitap ekleyince burada öneri çıkar.'}
            </span>
            <div className="home-pick-actions">
              {book ? (
                <button type="button" className="secondary-btn home-btn slim" onClick={() => onStartBook(book.id)}>Okumaya başladım</button>
              ) : null}
              <Link to="/kitaplik" className="home-link-btn">Kitaplık'ta aç</Link>
            </div>
          </div>
          <button
            type="button"
            className="home-icon-btn home-pick-reroll"
            onClick={onRerollBook}
            disabled={bookCount < 2}
            aria-label="Başka bir kitap öner"
            title={bookCount < 2 ? 'Yeni öneri için en az iki kitap gerekli' : 'Başka bir kitap öner'}
          >
            <ToolIcon name="refresh" className="tool-icon" />
          </button>
        </div>
      </div>
    </HomeCard>
  );
}
