import axios from 'axios';
import LogFit from 'logfit';
import Rollbar from 'rollbar';
import LazyLoad from 'vanilla-lazyload';
import varsnap from 'varsnap';

import 'normalize.css/normalize.css';
import 'bootstrap/dist/css/bootstrap.css';
import 'bootstrap/dist/js/bootstrap.js';
import '../css/global.css';

const rollbarConfig = {
  accessToken: process.env.ROLLBAR_CLIENT_TOKEN,
  captureUncaught: true,
  payload: {
    environment: process.env.ENVIRONMENT,
  },
};
if (process.env.ENVIRONMENT !== 'development') {
  Rollbar.init(rollbarConfig);
}

const logfit = new LogFit({
  source: process.env.LOGFIT_CLIENT_TOKEN,
});
logfit.report();

varsnap.updateConfig({
  varsnap: process.env.VARSNAP,
  env: process.env.ENVIRONMENT,
  producerToken: process.env.VARSNAP_PRODUCER_TOKEN,
  consumerToken: process.env.VARSNAP_CONSUMER_TOKEN,
});

const lazyLoadInstance = new LazyLoad({});
let searchCancel = undefined;

function getJSON(url, params, cancellable) {
  const options = {
    method: 'GET',
    url: url,
    responseType: 'json',
    params: params,
  };
  if (cancellable) {
    options.cancelToken = new axios.CancelToken((c) => { searchCancel = c; });
  }
  const ajaxPromise = axios(options).then(response => {
    return response.data;
  }).catch(error => {
    return {'status': error};
  });
  return ajaxPromise;
}

function showPost(postID) {
  const url = '/postdata/' + postID;
  getJSON(url, {}, false).then((data) => {
    setResults('');
    addResults(data);
  });
}

function getQuery() {
  const query = document.getElementById('query').value;
  return query;
}

function createElement(tag, attributes, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

function safeURL(url) {
  try {
    const protocol = new URL(url, window.location.href).protocol;
    if (protocol === 'http:' || protocol === 'https:') return url;
  } catch {
    // fall through
  }
  return '#';
}

function setResults(html) {
  document.getElementById('results').innerHTML = html;
}

function updateResults(query, offset) {
  if (searchCancel !== undefined) {
    searchCancel();
    searchCancel = undefined;
  }
  const params = {
    query: query,
    offset: offset,
  };
  getJSON('/search', params, true).then((data) => {
    searchCancel = undefined;
    setResults('');
    savePagination(data);
    updateURL(query);
    addResults(data);
    window.scrollTo(0, 0);
  }).catch(() => {
    // no-op
  });
}
// Cannot serialize and compare axios request
// updateResults = varsnap(updateResults);

function savePagination(data) {
  const dataElement = document.getElementById('data');
  dataElement.replaceChildren(
    createElement('input', {type: 'hidden', id: 'paginateCount', value: data.data.length}),
    createElement('input', {type: 'hidden', id: 'offset', value: data.offset}),
    createElement('input', {type: 'hidden', id: 'totalResults', value: data.totalResults}),
  );
  return dataElement.innerHTML;
}
savePagination = varsnap(savePagination); // eslint-disable-line no-func-assign

function updateURL(query) {
  let url = '/';
  if (query !== undefined && query !== '') {
    url += '?query=' + encodeURIComponent(query);
  }
  const urlPath = window.location.pathname.split('/');
  if (urlPath[1] === 'post') {
    history.pushState({}, 'Reaction Pics', url);
  } else {
    history.replaceState({}, 'Reaction Pics', url);
  }
  return url;
}
// Security issue when running in headless browser
// updateURL = varsnap(updateURL);

function addResults(data) {
  let resultHTML = '';
  for (let x=0; x<data.data.length; x++) {
    const post = data.data[x];
    resultHTML += addResult(post);
  }
  if (data.data.length + data.offset < data.totalResults) {
    const arrow = createElement('span', {class: 'glyphicon glyphicon-menu-right', 'aria-hidden': 'true'});
    const next = createElement('a', {class: 'btn btn-primary', href: '#', id: 'paginateNext'}, 'Next Page ', arrow);
    resultHTML += next.outerHTML;
  }
  setResults(resultHTML);
  const paginateNextElement = document.getElementById('paginateNext');
  if (paginateNextElement !== null) {
    paginateNextElement.addEventListener('click', paginateNext);
  }
  lazyLoadInstance.update();
  return resultHTML;
}
addResults = varsnap(addResults); // eslint-disable-line no-func-assign

function paginateNext() {
  let offset = parseInt(document.getElementById('offset').value, 10);
  offset += parseInt(document.getElementById('paginateCount').value, 10);
  updateResults(getQuery(), offset);
}

function addResult(postData) {
  const result = createElement('div', {class: 'result'});
  const title = postData.url
    ? createElement('a', {href: safeURL(postData.internalURL)}, postData.title)
    : postData.title;
  result.append(createElement('h2', {}, title));
  if (postData.image) {
    let media;
    if (postData.image.endsWith('.mp4')) {
      media = createElement('video', {class: 'result-img', autoplay: '', loop: '', muted: ''},
        createElement('source', {src: safeURL(postData.image), type: 'video/mp4'}));
    } else {
      media = createElement('img', {'data-src': safeURL(postData.image), class: 'result-img lazy'});
    }
    result.append(createElement('p', {}, media));
  }
  if (postData.likes) {
    const thumbsUp = createElement('span', {class: 'glyphicon glyphicon-thumbs-up', 'aria-hidden': 'true'});
    const likes = createElement('a', {href: '#', id: 'likes', class: 'btn btn-success disabled'},
      postData.likes + ' ', thumbsUp);
    result.append(createElement('p', {}, likes));
    result.append(createElement('p', {}, createElement('a', {href: safeURL(postData.url)}, 'Original')));
  }
  return result.outerHTML;
}
addResult = varsnap(addResult); // eslint-disable-line no-func-assign

function stats() {
  return getJSON('/stats.json', {}, false).then((data) => {
    const line = 'Currently indexing ' + data.postCount + ' posts';
    document.getElementById('indexStat').textContent = line;
    const suggestions = [createElement('span', {class: 'suggestion'}, 'Try:')];
    for (const keyword of data.keywords.slice(0, 10)) {
      const link = createElement('a', {href: '/?query=' + encodeURIComponent(keyword), class: 'btn btn-secondary btn-sm'}, keyword);
      suggestions.push(createElement('span', {class: 'suggestion'}, link));
    }
    document.getElementById('suggestions').replaceChildren(...suggestions);
  });
}
// Cannot serialize and compare axios request
// stats = varsnap(stats);

function getParameterByName(url, name) {
  return new URL(url).searchParams.get(name);
}
getParameterByName = varsnap(getParameterByName); // eslint-disable-line no-func-assign

document.addEventListener('DOMContentLoaded', function() {
  const query = getParameterByName(window.location.href, 'query');
  if (query !== undefined && query !== '') {
    document.getElementById('query').value = query;
  }
  document.getElementById('query').addEventListener('input', () => updateResults(getQuery()));
  const urlPath = window.location.pathname.split('/');
  if (urlPath[1] === 'post') {
    showPost(urlPath[2]);
  } else {
    updateResults(getQuery());
  }
  stats();
});
