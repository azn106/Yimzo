

    const setupCookie = cookieHeader(setup.headers['set-cookie']);
    const setupSetCookie = (Array.isArray(setup.headers['set-cookie'])
      ? setup.headers['set-cookie'][0]
      : setup.headers['set-cookie']) as string;
    expect(setupSetCookie).toMatch(/HttpOnly/i);
    expect(setupSetCookie).toMatch(/Secure/i);
    expect(setupSetCookie).toMatch(/SameSite=None/i);
    expect(setupSetCookie).toMatch(/Partitioned/i);

    const meAfterSetup = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', setupCookie)
      .expect(200);
    expect(meAfterSetup.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(401);

    const login = await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'AdminPass123!' })
      .expect(200);
    const loginCookie = cookieHeader(login.headers['set-cookie']);
    const meAfterLogin = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(200);
    expect(meAfterLogin.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', loginCookie)
      .expect(200);

    await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(401);
  });
});

    const publicConfig = await request(handle.app).get('/api/app-config').expect(200);
    expect(publicConfig.body.appUrls).toEqual({
      yimly: 'https://jukebox.example.com',
      yimsta: 'https://karaoke.example.com',
      yimzo: 'https://manage.example.com',
    });


    const setupCookie = cookieHeader(setup.headers['set-cookie']);
    const setupSetCookie = (Array.isArray(setup.headers['set-cookie'])
      ? setup.headers['set-cookie'][0]
      : setup.headers['set-cookie']) as string;
    expect(setupSetCookie).toMatch(/HttpOnly/i);
    expect(setupSetCookie).toMatch(/Secure/i);
    expect(setupSetCookie).toMatch(/SameSite=None/i);
    expect(setupSetCookie).toMatch(/Partitioned/i);

    const meAfterSetup = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', setupCookie)
      .expect(200);
    expect(meAfterSetup.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(401);

    const login = await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'AdminPass123!' })
      .expect(200);
    const loginCookie = cookieHeader(login.headers['set-cookie']);
    const meAfterLogin = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(200);
    expect(meAfterLogin.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', loginCookie)
      .expect(200);

    await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(401);
  });
});
