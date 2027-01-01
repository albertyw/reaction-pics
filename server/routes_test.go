package server

import (
	"io"
	"net/http"
	"net/http/httptest"

	"github.com/albertyw/reaction-pics/model"
	"go.uber.org/zap"
)

func (s *HandlerTestSuite) TestRoutes() {
	s.T().Setenv("HOST", "https://example.com")
	post := model.Post{ID: 42, Title: "Test Post"}
	s.deps.board.AddPost(model.Post{ID: 7, Title: "Another Post"})
	s.deps.board.AddPost(post)
	mux := newMux(s.deps.board, s.deps.logger)

	for _, tc := range []struct {
		path string
		want string
	}{
		{"/", s.deps.appCacheString},
		{"/favicon.ico", "\x00\x00\x01\x00"},
		{"/robots.txt", ""},
		{"/.well-known/security.txt", "Contact"},
		{"/search?query=test+post&offset=1", `"offset":1`},
		{"/postdata/42", `"totalResults":1`},
		{post.InternalURL(), `property="og:title" content="Test Post"`},
		{"/stats.json", `"postCount":"2"`},
		{"/sitemap.xml", post.InternalURL()},
		{"/static/favicon/manifest.json", `"icons"`},
	} {
		s.Run(tc.path, func() {
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			res := httptest.NewRecorder()
			mux.ServeHTTP(res, req)

			s.Equal(http.StatusOK, res.Code)
			if tc.want == "" {
				s.Empty(res.Body.String())
			} else {
				s.Contains(res.Body.String(), tc.want)
			}
			s.Equal(1, s.logs.FilterMessage(tc.path).Len())
		})
	}
}

func (s *HandlerTestSuite) TestRouteNotFoundAndMethodNotAllowed() {
	mux := newMux(s.deps.board, s.deps.logger)
	res := httptest.NewRecorder()
	mux.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/unknown", nil))
	s.Equal(http.StatusNotFound, res.Code)

	res = httptest.NewRecorder()
	mux.ServeHTTP(res, httptest.NewRequest(http.MethodPost, "/search", nil))
	s.Equal(http.StatusMethodNotAllowed, res.Code)
	s.Contains(res.Header().Get("Allow"), http.MethodGet)
}

type failedWriter struct {
	http.ResponseWriter
}

func (failedWriter) Write([]byte) (int, error) {
	return 0, io.ErrClosedPipe
}

func (s *HandlerTestSuite) TestResponseWriteErrors() {
	s.deps.board.AddPost(model.Post{ID: 42, Title: "Test Post"})
	mux := newMux(s.deps.board, s.deps.logger)
	for _, path := range []string{
		"/", "/favicon.ico", "/robots.txt", "/.well-known/security.txt",
		"/search", "/postdata/42", "/post/42", "/stats.json", "/sitemap.xml",
	} {
		s.Run(path, func() {
			s.logs.TakeAll()
			req := httptest.NewRequest(http.MethodGet, path, nil)
			mux.ServeHTTP(failedWriter{httptest.NewRecorder()}, req)

			// The response may already be committed when a client disconnects.
			entries := s.logs.FilterLevelExact(zap.ErrorLevel).All()
			s.Require().Len(entries, 1)
			s.Equal(io.ErrClosedPipe.Error(), entries[0].ContextMap()["error"])
		})
	}
}
