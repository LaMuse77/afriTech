document.querySelectorAll('.toggle-password').forEach(function (bouton) {
    const champ = document.getElementById(
        bouton.getAttribute('aria-controls')
    );

    const icone = bouton.querySelector('i');

    if (!champ) return;

    bouton.addEventListener('click', function () {
        const visible = champ.type === 'password';

        champ.type = visible ? 'text' : 'password';

        icone.classList.toggle('fa-eye', !visible);
        icone.classList.toggle('fa-eye-slash', visible);

        bouton.setAttribute('aria-pressed', String(visible));

        bouton.setAttribute(
            'aria-label',
            visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
        );

        champ.focus();
    });
});