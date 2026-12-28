(() => {
  const bucket = 'oryang-report-photos';
  const pageSize = 18;
  const grid = document.querySelector('#items');
  const template = document.querySelector('#item-template');
  const keyword = document.querySelector('#keyword');
  const searchForm = document.querySelector('#search-form');
  const board = document.querySelector('#board');
  const count = document.querySelector('#result-count');
  const empty = document.querySelector('#empty');
  const emptyMessage = document.querySelector('#empty-message');
  const resetSearch = document.querySelector('#reset-search');
  const boardStatus = document.querySelector('#board-status');
  const more = document.querySelector('#load-more');
  const report = document.querySelector('#report');
  const detail = document.querySelector('#detail');
  const form = document.querySelector('#report-form');
  const photoInput = document.querySelector('#photo');
  const preview = document.querySelector('#preview');
  const photoLabel = document.querySelector('#photo-label');
  const submitButton = document.querySelector('#submit-report');
  const formError = document.querySelector('#form-error');
  const notice = document.querySelector('#notice');
  const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });
  const photoUrls = new Map();
  let connection;
  let nextPage = 0;
  let listingVersion = 0;
  let searchTimer;
  let previewUrl;
  let noticeTimer;
  let detailPath;

  async function photoUrl(path) {
    const boardConnection = connection;
    if (!boardConnection) return null;
    if (!photoUrls.has(path)) {
      const transfer = (async () => {
        const { data, error } = await boardConnection.client.storage.from(bucket).download(path);
        if (error) throw error;
        if (connection !== boardConnection) return null;
        return URL.createObjectURL(data);
      })().catch((error) => {
        if (photoUrls.get(path) === transfer) photoUrls.delete(path);
        throw error;
      });
      photoUrls.set(path, transfer);
    }
    return photoUrls.get(path);
  }

  const loadImages = new IntersectionObserver((entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      photoUrl(target.dataset.path).then((url) => {
        if (target.isConnected && url) target.src = url;
      }).catch(() => {
        if (target.isConnected) target.alt = '사진을 불러오지 못했어요';
      });
    }
  }, { rootMargin: '180px' });

  function appendItems(items) {
    const cards = document.createDocumentFragment();
    items.forEach((item, index) => {
      const card = template.content.firstElementChild.cloneNode(true);
      const image = card.querySelector('img');
      const date = card.querySelector('time');
      card.dataset.id = item.id;
      card.style.setProperty('--delay', Math.min(index, 5) * 30 + 'ms');
      image.dataset.path = item.photo_path;
      card.querySelector('.card-name').textContent = item.item_name;
      card.querySelector('[data-found]').textContent = item.found_place;
      card.querySelector('[data-stored]').textContent = item.stored_place;
      date.dateTime = item.created_at;
      date.textContent = dateFormat.format(new Date(item.created_at));
      card.addEventListener('click', () => showDetails(item));
      cards.append(card);
      loadImages.observe(image);
    });
    grid.append(cards);
  }

  async function loadPage(version = listingVersion) {
    const boardConnection = connection;
    if (!boardConnection || version !== listingVersion) return;
    const offset = nextPage;
    const terms = keyword.value.normalize('NFC').trim().split(/\s+/u).filter(Boolean);
    more.disabled = true;
    boardStatus.textContent = '제보를 불러오고 있어요.';
    boardStatus.hidden = false;

    try {
      let query = boardConnection.client.from('oryang_found_reports')
        .select('id,item_name,found_place,stored_place,description,photo_path,created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + pageSize - 1);
      for (const term of terms) {
        query = query.ilike('search_text', '%' + term.replace(/[\\%_]/g, '\\$&') + '%');
      }
      const { data, count: total, error } = await query;
      if (connection !== boardConnection || version !== listingVersion) return;
      if (error) throw error;
      const existingIds = new Set(Array.from(grid.children, (card) => card.dataset.id));
      appendItems(data.filter((item) => !existingIds.has(item.id)));
      nextPage = offset + data.length;
      count.textContent = total + '건';
      emptyMessage.textContent = terms.length ? '검색어와 일치하는 물건이 없어요.' : '등록된 습득물이 없어요.';
      empty.hidden = grid.children.length !== 0;
      resetSearch.hidden = terms.length === 0;
      more.textContent = '더 보기';
      more.hidden = nextPage >= total || data.length === 0;
      boardStatus.hidden = true;
    } catch {
      if (connection !== boardConnection || version !== listingVersion) return;
      boardStatus.textContent = '제보를 불러오지 못했어요.';
      more.textContent = '다시 불러오기';
      more.hidden = false;
    } finally {
      if (connection === boardConnection && version === listingVersion) more.disabled = false;
    }
  }

  function startSearch(delay = 0) {
    clearTimeout(searchTimer);
    const version = ++listingVersion;
    nextPage = 0;
    loadImages.disconnect();
    grid.replaceChildren();
    count.textContent = '';
    empty.hidden = true;
    more.hidden = true;
    boardStatus.hidden = true;
    searchTimer = setTimeout(() => loadPage(version), delay);
  }

  function showDetails(item) {
    document.querySelector('#detail-title').textContent = item.item_name;
    document.querySelector('#detail-found').textContent = item.found_place;
    document.querySelector('#detail-stored').textContent = item.stored_place;
    const description = document.querySelector('#detail-description');
    description.textContent = item.description;
    description.hidden = !item.description;
    const detailPhoto = document.querySelector('#detail-photo');
    detailPhoto.removeAttribute('src');
    detailPhoto.alt = item.item_name + ' 사진';
    detailPhoto.hidden = true;
    detailPath = item.photo_path;
    detail.showModal();
    photoUrl(item.photo_path).then((url) => {
      if (detail.open && detailPath === item.photo_path && url) {
        detailPhoto.src = url;
        detailPhoto.hidden = false;
      }
    }).catch(() => {});
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    preview.removeAttribute('src');
    preview.hidden = true;
    photoLabel.textContent = '사진 찍기 또는 선택';
  }

  async function preparePhoto(file) {
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      throw new Error('이미지 파일을 선택해 주세요.');
    }
    const temporaryUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = temporaryUrl;
      await image.decode().catch(() => {
        throw new Error('사진을 열 수 없어요. JPG, PNG 또는 WebP 파일로 다시 올려 주세요.');
      });
      const scale = Math.min(1, 960 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .82));
      if (!blob) throw new Error('사진을 저장할 수 없어요. 다른 사진으로 다시 시도해 주세요.');
      return blob;
    } finally {
      URL.revokeObjectURL(temporaryUrl);
    }
  }

  function showNotice(message) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 4200);
  }

  function scrollToBoard() {
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    board.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
  }

  keyword.addEventListener('input', () => startSearch(220));
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    startSearch();
    scrollToBoard();
  });
  resetSearch.addEventListener('click', () => {
    keyword.value = '';
    startSearch();
    keyword.focus();
  });
  more.addEventListener('click', () => loadPage());
  document.querySelector('#open-report').addEventListener('click', () => report.showModal());
  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });
  report.addEventListener('cancel', (event) => {
    if (submitButton.disabled) event.preventDefault();
  });
  photoInput.addEventListener('change', () => {
    clearPreview();
    formError.hidden = true;
    const file = photoInput.files[0];
    if (!file) return;
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.hidden = false;
    photoLabel.textContent = '사진 바꾸기';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const boardConnection = connection;
    if (!boardConnection || submitButton.disabled) return;
    const fields = new FormData(form);
    const id = crypto.randomUUID();
    const record = {
      id,
      item_name: fields.get('itemName').trim(),
      found_place: fields.get('found').trim(),
      stored_place: fields.get('stored').trim(),
      description: fields.get('details').trim(),
      photo_path: boardConnection.userId + '/' + id + '.jpg',
    };
    formError.hidden = true;
    if (!record.item_name || !record.found_place || !record.stored_place) {
      formError.textContent = '물건 이름과 두 장소를 모두 적어 주세요.';
      formError.hidden = false;
      return;
    }

    const closeButton = report.querySelector('[data-close]');
    const photos = boardConnection.client.storage.from(bucket);
    submitButton.disabled = true;
    closeButton.disabled = true;
    submitButton.textContent = '제보 등록 중';
    let attemptedUpload = false;
    let published = false;
    try {
      const photo = await preparePhoto(fields.get('photo'));
      if (connection !== boardConnection) return;
      attemptedUpload = true;
      const { error: uploadError } = await photos.upload(record.photo_path, photo, { contentType: 'image/jpeg' });
      if (uploadError || connection !== boardConnection) throw new Error('사진을 올리지 못했어요. 다시 시도해 주세요.');
      const { error: insertError } = await boardConnection.client.from('oryang_found_reports').insert(record);
      if (insertError) {
        const { data } = await boardConnection.client.from('oryang_found_reports').select('id').eq('id', id).maybeSingle();
        if (!data) throw new Error('제보를 등록하지 못했어요. 다시 시도해 주세요.');
      }
      published = true;
      if (connection !== boardConnection) return;
      form.reset();
      clearPreview();
      report.close();
      keyword.value = '';
      startSearch();
      scrollToBoard();
      showNotice('제보를 등록했어요.');
    } catch (error) {
      if (attemptedUpload && !published) {
        try { await photos.remove([record.photo_path]); } catch {}
      }
      if (connection === boardConnection) {
        formError.textContent = error.message;
        formError.hidden = false;
      }
    } finally {
      submitButton.disabled = false;
      closeButton.disabled = false;
      submitButton.textContent = '목록에 등록하기';
    }
  });

  window.addEventListener('oryang:board-access', (event) => {
    connection = event.detail;
    if (report.open) report.close();
    if (detail.open) detail.close();
    form.reset();
    clearPreview();
    for (const pending of photoUrls.values()) {
      pending.then((url) => { if (url) URL.revokeObjectURL(url); }).catch(() => {});
    }
    photoUrls.clear();
    notice.hidden = true;
    keyword.value = '';
    startSearch();
  });
})();
